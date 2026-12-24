/* Native contracts only. No dependency on the legacy card or screen renderers. */
(function () {
  'use strict';
  async function read(command, args) {
    const bridge = window.__TAURI__ && window.__TAURI__.core;
    if (!bridge) throw new Error('Desktop connection unavailable.');
    const value = await bridge.invoke(command, args || {});
    /* Planets are shown by name: the names an answer says are kept, and the planet ids it shows that are not yet
       known here are resolved in one local read (mcp_planet_names) before the screen draws (kit.js K.places). */
    const places = command === 'mcp_planet_names' ? null : window.Kit && window.Kit.places;
    return places ? places.after(value) : value;
  }
  function observedRaid(value){
    const snapshot=value?.snapshot;
    if(snapshot?.planet_observed===false||(snapshot?.planet_observed==null&&snapshot?.warning?.startsWith('planet unavailable:'))){
      return {...value,snapshot:null,planet_id:snapshot.planet_id,unavailable:true,reason:snapshot.warning||'Planet observation unavailable.'};
    }
    return value;
  }
  let orderMutation=false;
  const localAssignments=new Set();
  async function assignBatch(services,plan,changed,windowLocked=false){
    const current=await services.armada(true);
    if (!plan.operator || current.primary?.player_id!==plan.operator) throw new Error('Account changed. Reopen the review.');
    if (!current.profiles.some(p=>p.id===plan.target)) throw new Error('Behaviour is no longer available. Reopen the review.');
    if(plan.ruleSnapshot){
      const latest=window.ConsoleAssignmentRules(plan.rows,plan.target,current.profiles).snapshot;
      if(JSON.stringify(latest)!==JSON.stringify(plan.ruleSnapshot))throw Error('Behaviour rules changed. Refresh Armada and review the assignments again.');
    }
    const roster=new Map(current.rows.filter(r=>r.role!=='founder').map(r=>[r.player_id,r]));
    if (plan.rows.some(r=>{
      const active=roster.get(r.id);
      return !active||(active.profile||active.behaviour||active.role)!==r.before||
        (Object.hasOwn(r,'beforeExplicit')&&active.assignedProfile!==r.beforeExplicit);
    })) throw new Error('Selected assignments changed. Refresh Armada and review again.');
    const key='structs.console.assignment.'+plan.operator;
    let report={operator:plan.operator,target:plan.target,at:Date.now(),rows:plan.rows.map(r=>({...r,state:'Not attempted'}))};
    let pending=report.rows;
    if(plan.previousReport){
      const saved=JSON.parse(localStorage.getItem(key)||'null');
      if(saved?.id!==plan.previousReport || !saved.finished || saved.target!==plan.target || saved.operator!==plan.operator)throw Error('Assignment report changed. Reopen the latest results.');
      const byPlayer=new Map(saved.rows.map(row=>[row.id,row]));
      pending=plan.rows.map(row=>byPlayer.get(row.id));
      if(!pending.length||byPlayer.size!==saved.rows.length||new Set(pending).size!==pending.length||
        pending.some((row,i)=>row?.state!=='Not attempted'||row.before!==plan.rows[i].before||
          row.beforeExplicit!==plan.rows[i].beforeExplicit))throw Error('Remaining assignments changed. Reopen the report.');
      report=saved;
    }
    const historyKey=key+'.history';
    if(!plan.previousReport){
      let previous;
      try{previous=JSON.parse(localStorage.getItem(key)||'null');}catch{/* A damaged previous report cannot be archived. */}
      if(previous?.id && previous.operator===plan.operator && Array.isArray(previous.rows)){
        const history=services.assignmentHistory(plan.operator).filter(item=>item.id!==previous.id);
        history.unshift(previous);history.length=Math.min(history.length,9);
        while(history.length){
          try{localStorage.setItem(historyKey,JSON.stringify(history));break;}
          catch(error){if(error.name!=='QuotaExceededError')throw error;history.pop();}
        }
        if(!history.length)localStorage.removeItem(historyKey);
      }
    }
    report.id=crypto.randomUUID();
    report.finished=false;
    report.windowLocked=windowLocked;
    const save=()=>{
      const value=JSON.stringify(report);
      try{localStorage.setItem(key,value);}
      catch(error){
        if(error.name!=='QuotaExceededError'||!localStorage.getItem(historyKey))throw error;
        localStorage.removeItem(historyKey);localStorage.setItem(key,value);
      }
      changed(report);
    };
    save();
    for(let offset=0;offset<pending.length;offset+=24) {
      if(offset){
        try{
          const observed=await read('mcp_roster',{refreshIfOlderMs:0});
          if(observed?.rows?.find(r=>r.role==='primary')?.player_id!==plan.operator)throw new Error('Account changed; remaining assignments were not attempted.');
        }catch(error){report.finished=true;save();throw error;}
      }
      const chunk=pending.slice(offset,offset+24);
      chunk.forEach(r=>{r.requestId=crypto.randomUUID();r.preparedAt=Date.now();r.state='Unconfirmed';});save();
      await Promise.all(chunk.map(async r=>{
        try {const response=await read('mcp_config_set',{domain:'profile',payload:{action:'assign',id:plan.target,player:r.id,request_id:r.requestId}});
          if(!response || response.ok!==true) throw new Error('Assignment acknowledgement was not returned.');
          r.state='Confirmed';r.activity=response.activity || null;
        } catch(e) {r.error=String(e.message || e);}
        r.settledAt=Date.now();
      }));
      report.finished=offset+24>=pending.length || chunk.some(r=>r.state==='Unconfirmed');
      save();
      if(chunk.some(r=>r.state==='Unconfirmed')) break;
    }
    return report;
  }
  window.ConsoleTargetLists=result=>{
    const l=result?.lists,player=id=>typeof id==='string'&&/^1-\d{1,9}$/.test(id),guild=id=>typeof id==='string'&&/^0-\d{1,9}$/.test(id);
    if(!Array.isArray(l?.protected_players)||!l.protected_players.every(player)||
       !Array.isArray(l.allies)||!l.allies.every(guild)||!Array.isArray(l.partners)||!l.partners.every(id=>l.allies.includes(id))||
       !Array.isArray(l.priority_guilds)||!l.priority_guilds.every(g=>guild(g?.guild_id)&&Number.isFinite(g.weight)&&g.weight>=0&&g.weight<=10))throw Error('Target list readings unavailable.');
    const partners=new Set(l.partners);
    return {player:l.protected_players.map(id=>({id})),allied:l.allies.map(id=>({id,partner:partners.has(id)})),
      priority:l.priority_guilds.map(g=>({id:g.guild_id,weight:g.weight,label:typeof g.label==='string'?g.label:''})).sort((a,b)=>b.weight-a.weight)};
  };
  window.ConsoleRivalRows=result=>{
    const rows=result?.lists?.grudges;
    if(!Array.isArray(rows)||!rows.every(r=>/^1-\d{1,9}$/.test(r?.player_id)&&typeof r.muted==='boolean'&&typeof r.expired==='boolean'))throw Error('Rival records unavailable.');
    return rows;
  };
  // Older rally messages can lack a fleet or attacker. Require one positive
  // identity match and reject any conflicting reference in the same sighting.
  function openRaidRally(rallies, member, planet, observation){
    if(!observation||!member||!planet||!Array.isArray(rallies))return null;
    return rallies.find(row=>{
      const raid=row?.rally?.raid;
      if(row?.closed||!raid||raid.member!==member||raid.planet!==planet)return false;
      if(raid.attacker&&observation.by&&raid.attacker!==observation.by)return false;
      if(raid.fleet&&observation.fleet&&raid.fleet!==observation.fleet)return false;
      return (raid.attacker&&raid.attacker===observation.by)||(raid.fleet&&raid.fleet===observation.fleet);
    })||null;
  }
  window.ConsoleOpenRaidRally=openRaidRally;
  /* What this player may do with a battle message. openSimulation checks it again before it opens anything. */
  window.ConsoleSimulationRoles = function (view) {
    const f = view && view.frame;
    if (!f) return [];
    if (f.kind !== 'invite') return ['challenge', 'result'].includes(f.kind) ? ['practice'] : [];
    const state = view.live && view.live.state;
    if (['ended', 'cancelled'].includes(state)) return [];
    if (['live', 'lobby'].includes(state)) return ['watch'];
    if (state || (view.author && view.author.self) || !view.me || !Number.isFinite(view.ts) || Date.now() - view.ts > 900000) return [];
    return !f.to || !f.to.length || f.to.includes(view.me) ? ['guest'] : [];
  };
  window.ConsoleServices = {
    commandShips:(owners,condition,page)=>read('mcp_armada_structs',{filter:{hull_group:{owners,condition,view:'command_ships'}},page,page_size:25}),
    hullReadiness:(owners,condition,page,columns={},sort='hp_share')=>read('mcp_armada_structs',{
      filter:{hull_group:{owners,condition,...(Object.keys(columns).length?{columns}:{})}},sort,page,page_size:25
    }),
    setStartupLayout:(name,expectedRevision)=>read('console_layout_startup',{name,expectedRevision}),
    desktopLayouts:()=>read('console_layouts_read'),
    saveDesktopLayout:(layout,expectedRevision,remove=false)=>read('console_layout_save',{layout,expectedRevision,remove}),
    previewDesktopWindow:(name,expectedRevision,label,display)=>read('console_layout_preview',{name,expectedRevision,label,display}),
    restoreDesktopWindow:(name,expectedRevision,label,preview)=>read('console_layout_restore',{name,expectedRevision,label,preview}),
    guildMark:guildId=>read('desktop_guild_mark',{guildId}),
    remoteImage:url=>read('remote_image',{url}),
    guildConnections:()=>read('get_guild_configs'),
    async changeGuildConnection(before,after,current){
      if(!current())throw Error('Connection editor closed.');
      await read('console_guild_connection',{before,after});
      const id=(before||after).guild_id;
      try{const observed=(await this.guildConnections()).find(c=>c.guild_id===id);
        if(!after){if(observed)throw Error('Connection is still present.');return null;}
        if(!observed||['guild_id','name','guild_tag','guild_api','reactor_api','client_ws','grass_nats_ws','matrix_url'].some(k=>(observed[k]||null)!==(after[k]||null)))throw Error('Saved connection differs.');
        return observed;
      }catch(error){throw Error('Change acknowledged; reload to verify connections. '+String(error.message||error));}
    },
    discoverGuildConnections:()=>read('refresh_guild_directory'),
    checkGuildEndpoint:(guild,endpoint)=>read('terminal_found_check_endpoint',{guildId:guild,endpoint}),
    async saveGuildConnection(before,draft,current){
      const keys=['guild_api','reactor_api','client_ws','grass_nats_ws','matrix_url'];for(const key of keys){const value=draft[key];if(key==='matrix_url'&&!value)continue;let url;try{url=new URL(value);}catch{throw Error('Enter a valid URL for '+key); }if(url.username||url.password||!(['client_ws','grass_nats_ws'].includes(key)?['ws:','wss:']:['http:','https:']).includes(url.protocol))throw Error('Unsupported URL for '+key);}
      const all=await this.guildConnections(),fresh=all.find(c=>c.guild_id===before.guild_id);if(!fresh||JSON.stringify(fresh)!==JSON.stringify(before))throw Error('Connection changed. Reload before saving.');if(!current())throw Error('Connection editor closed.');const config={...fresh};for(const key of keys)config[key]=draft[key]||null;config.guild_api=config.guild_api.replace(/\/+$/,'');await read('console_guild_connection',{before:fresh,after:config});
      try{const observed=(await this.guildConnections()).find(c=>c.guild_id===before.guild_id);if(!observed||keys.some(k=>(observed[k]||null)!==(config[k]||null)))throw Error('Saved endpoints differ.');return observed;}catch(error){throw Error('Save acknowledged; reload to verify connections. '+String(error.message||error));}
    },
    useGuildConnection:guild=>read('apply_guild_switch',{guildId:guild}),
    redemptionSigner:player=>read('mcp_signer_for',{verb:'redeem',object:player}),
    async redeemTokens(plan,current){
      try{if(!/^uguild\.0-\d{1,9}$/.test(plan.denom)||![plan.amount,plan.minimum].every(n=>Number.isSafeInteger(n)&&n>0))throw Error('Enter valid token and minimum Alpha amounts.');
       const account=await this.armada(true);if(account.primary?.player_id!==plan.operator||![account.primary,...account.rows].some(r=>r?.player_id===plan.player))throw Error('Held account changed. Review redemption again.');
       const [inventory,signer]=await Promise.all([this.transferInventory(plan.player),this.redemptionSigner(plan.player)]);const coin=inventory?.assets?.find(a=>a.denom===plan.denom&&!a.retained);
       if(!coin||!(typeof coin.amount==='string'?/^\d+$/.test(coin.amount):Number.isSafeInteger(coin.amount)&&coin.amount>=0)||BigInt(coin.amount)<BigInt(plan.amount))throw Error('Token balance is unavailable or too low.');if(signer?.held!==true||signer.id!==plan.signer.id||signer.index!==plan.signer.index)throw Error('Redemption signer changed. Review again.');if(!current())throw Error('Redemption closed.');
      }catch(error){error.beforeSubmission=true;throw error;}
      return read('terminal_guild_bank_redeem',{denom:plan.denom,amount:plan.amount,minAmountAlpha:plan.minimum,player:plan.player});
    },
    guildBanks:()=>read('terminal_guild_banks'),
    guildBankHistory:guild=>read('terminal_guild_bank_history',{guildId:guild}),
    transferStores:()=>read('mcp_alpha_stores'),
    transferInventory:async player=>{const data=await read('mcp_inventory',{player});return data&&Array.isArray(data.assets)?{...data,assets:data.assets.map(asset=>({...asset,amount:asset.amount_exact??asset.amount}))}:data;},
    retainedPreview:player=>read('mcp_collect_retained_preview',{player}),
    async collectRetained(plan,current){
      try{const account=await this.accountContext();if(!plan.operator||account?.player_id!==plan.operator)throw Error('Account changed. Reopen Transfers.');
        const fresh=await this.retainedPreview(plan.player);if(fresh?.ok!==true||fresh.player?.player_id!==plan.player)throw Error((fresh?.problems||[]).join('; ')||'Collection unavailable.');
        const coins=p=>JSON.stringify((p.coins||[]).map(c=>[c.denom,c.amount]).sort((a,b)=>a[0].localeCompare(b[0])));
        if(fresh.player.address!==plan.preview.player.address||fresh.vault_address!==plan.preview.vault_address||coins(fresh)!==coins(plan.preview))throw Error('Retained balances changed. Review again.');if(!current())throw Error('Collection closed.');
      }catch(error){const refusal=new Error(String(error.message||error));refusal.beforeSubmission=true;throw refusal;}
      const result=await read('mcp_collect_retained',{player:plan.player});if(result?.ok!==true)throw Error('Collection acknowledgement unavailable.');return result;
    },
    previewTransfer:(act,args)=>read('mcp_ticket_preview',{act,args}),
    sendTransfer(plan,current){if(!['send','guild_send'].includes(plan.act))throw Error('Invalid transfer type.');return this.signEconomyReview(plan,current);},
    async signEconomyReview(plan,current){
      try{if(!['send','guild_send','mint','fund'].includes(plan.act))throw Error('Invalid economy action.');const account=await this.armada(true);if(account.primary?.player_id!==plan.operator)throw Error('Account changed. Review the transfer again.');
       const fresh=await this.previewTransfer(plan.act,plan.args);if(fresh.refusal||fresh.none_held)throw Error(fresh.refusal?.words||'No held identity can sign this action.');
       if(['effect','signers','signs_words','balance'].some(k=>JSON.stringify(fresh[k])!==JSON.stringify(plan.preview[k])))throw Error('Action preview changed. Review again.');if(!current())throw Error('Transfer closed.');
      }catch(error){error.beforeSubmission=true;throw error;}
      return read('mcp_ticket_sign',{act:plan.act,args:{...plan.args,expect_signer:plan.preview.signs_as?.id}});
    },
    async orderLimits(){const rows=(await read('mcp_config_bundle'))?.order_limits;if(!Array.isArray(rows))throw Error('Order transaction limits unavailable.');return rows;},
    async saveOrderLimit(id,operator,before,limit,current){
      if(limit!==null&&(!Number.isInteger(limit)||limit<0||limit>4294967295))throw Error('Use a whole-number limit from 0 to 4294967295, or Unlimited.');
      const account=await this.armada(true);if(!operator||account.primary?.player_id!==operator)throw Error('Account changed. Reopen Orders.');
      const fresh=(await this.orderLimits()).find(row=>row.id===id);if(!fresh||fresh.limit!==before)throw Error('Transaction limit changed. Refresh Orders.');if(!current())throw Error('Order details closed.');
      const result=await read('mcp_config_set',{domain:'order_limit',payload:{order:id,expected:before,limit}});
      if(result?.ok!==true||result.order!==id||result.limit!==limit)throw Error('Limit save not confirmed. Refresh Orders before retrying.');
      try{const observed=(await this.orderLimits()).find(row=>row.id===id);if(!observed||observed.limit!==limit)throw Error('Limit changed after saving.');return observed;}catch(error){throw Error('Save acknowledged; refresh to verify the limit. '+String(error.message||error));}
    },
    async raidSettings(){const bundle=await read('mcp_config_bundle');if(!bundle?.loops?.raid||!Array.isArray(bundle.raid_postures))throw Error('Raid settings unavailable.');return {config:bundle.loops.raid,postures:bundle.raid_postures};},
    async saveRaidSettings(id,operator,before,draft,current){
      if(!['raid','patrol'].includes(id))throw Error('Unknown combat Order.');
      const patrol=['hunt_guilds','hunt_bots_only','hunt_skips_rest'],raid=['enabled','autonomy','interval_secs','posture','min_ore','min_score','give_up_after_mins','max_concurrent_raids','target_cooldown_mins','w_ore','w_opening','w_weakness','w_grudge','rivals_first','hunt_only'],keys=id==='patrol'?patrol:raid;
      if(id==='patrol'){
        if(!Array.isArray(draft.hunt_guilds)||draft.hunt_guilds.some(g=>typeof g!=='string'||!/^0-\d{1,9}$/.test(g))||new Set(draft.hunt_guilds).size!==draft.hunt_guilds.length||!patrol.slice(1).every(k=>typeof draft[k]==='boolean'))throw Error('Enter unique guild IDs and valid Patrol options.');
      }else if(typeof draft.enabled!=='boolean'||typeof draft.rivals_first!=='boolean'||typeof draft.hunt_only!=='boolean'||!['advise','auto'].includes(draft.autonomy)||!['cautious','opportunist','aggressive'].includes(draft.posture)||!['interval_secs','give_up_after_mins','max_concurrent_raids','target_cooldown_mins'].every(k=>Number.isSafeInteger(draft[k])&&draft[k]>=0)||draft.give_up_after_mins>4294967295||draft.target_cooldown_mins>4294967295||!['min_ore','min_score','w_ore','w_opening','w_weakness','w_grudge'].every(k=>Number.isFinite(draft[k])&&draft[k]>=0)||draft.min_score>100)throw Error('Check Raid mode, thresholds and limits.');
      const account=await this.armada(true);if(!operator||account.primary?.player_id!==operator)throw Error('Account changed. Reopen Orders.');
      const fresh=(await this.raidSettings()).config;if(keys.some(k=>JSON.stringify(fresh[k])!==JSON.stringify(before[k])))throw Error('Combat settings changed. Reopen this Order.');
      const state=await this.orders(),order=state?.orders?.find(o=>o.id===id);if(!order)throw Error('Order state unavailable.');if(order.hold&&(id==='patrol'||draft.enabled!==fresh.enabled))throw Error('Resume this held Order before changing these settings.');if(!current())throw Error('Order settings closed.');
      const config={...fresh};for(const key of keys)config[key]=draft[key];
      const result=await read('mcp_config_set',{domain:'loop',payload:{loop:'raid',config}});if(result?.ok!==true)throw Error('Save not confirmed. Refresh Orders before retrying.');
      try{const observed=(await this.raidSettings()).config;if(keys.some(k=>JSON.stringify(observed[k])!==JSON.stringify(config[k])))throw Error('Settings changed after saving.');return observed;}catch(error){throw Error('Save acknowledged; refresh Orders to verify current combat settings. '+String(error.message||error));}
    },
    harvestSettings(){return this.orderSettings('harvest');},
    saveHarvestSettings(operator,before,draft,current){return this.saveOrderSettings('harvest',operator,before,draft,current);},
    async orderSettings(id){
      const spec={delegation:{bool:['enabled','dry_run'],numbers:['interval_secs','max_grants_per_scan']},harvest:{bool:['enabled','refine','include_primary','auto_explore'],numbers:['ore_buffer','interval_secs']},build:{bool:['enabled','include_primary'],numbers:['complete_difficulty','interval_secs']},defend:{bool:['enabled','include_bait','include_raiders'],numbers:['interval_secs']},response:{bool:['enabled','include_primary_shooters'],numbers:['interval_secs','max_shots_per_hour']},sweep:{bool:['enabled','include_bait','dry_run'],numbers:['interval_secs','min_charge','max_sends_per_scan'],amounts:['min_send_alpha','keep_reserve_alpha']}}[id];
      if(!spec)throw Error('Unsupported Order settings.');
      const data=(await read('mcp_config_bundle'))?.loops?.[id];if(!data||!spec.bool.every(k=>typeof data[k]==='boolean')||!spec.numbers.every(k=>Number.isSafeInteger(data[k])&&data[k]>=0))throw Error('Order settings unavailable.');if(spec.amounts?.some(k=>!Number.isFinite(data[k])||data[k]<0))throw Error('Sweep amounts unavailable.');if(id==='response'&&!['advise','auto'].includes(data.autonomy))throw Error('Response mode unavailable.');return data;
    },
    async saveOrderSettings(id,operator,before,draft,current){
      const spec={delegation:{bool:['enabled','dry_run'],min:0},harvest:{whole:['ore_buffer'],bool:['enabled','refine','include_primary','auto_explore'],min:60},build:{difficulty:'complete_difficulty',bool:['enabled','include_primary'],min:60},defend:{bool:['enabled','include_bait','include_raiders'],min:60},response:{bool:['enabled','include_primary_shooters'],min:5},sweep:{bool:['enabled','include_bait','dry_run'],min:0}}[id];
      if(!spec)throw Error('Unsupported Order settings.');
      const {difficulty,bool,whole=[]}=spec;
      if((difficulty&&(!Number.isSafeInteger(draft[difficulty])||draft[difficulty]<1||draft[difficulty]>64))||!Number.isSafeInteger(draft.interval_secs)||draft.interval_secs<spec.min||!bool.every(k=>typeof draft[k]==='boolean'))throw Error('Check Order settings: '+(difficulty?'difficulty 1–64, ':'')+'scan interval at least '+spec.min+' seconds.');
      if(!whole.every(k=>Number.isSafeInteger(draft[k])&&draft[k]>=0))throw Error('Check Order settings: whole numbers, 0 or more.');
      if(id==='response'&&(!['advise','auto'].includes(draft.autonomy)||!Number.isSafeInteger(draft.max_shots_per_hour)||draft.max_shots_per_hour<0))throw Error('Choose a Response mode and a nonnegative hourly shot limit.');
      if(id==='sweep'&&(!['min_charge','max_sends_per_scan'].every(k=>Number.isSafeInteger(draft[k])&&draft[k]>=0)||!['min_send_alpha','keep_reserve_alpha'].every(k=>Number.isFinite(draft[k])&&draft[k]>=0)))throw Error('Sweep requires nonnegative Alpha amounts and whole-number charge and transfer limits.');
      if(id==='delegation'&&(!Number.isSafeInteger(draft.max_grants_per_scan)||draft.max_grants_per_scan<0))throw Error('Use a nonnegative whole-number grant limit.');
      const account=await this.armada(true);if(!operator||account.primary?.player_id!==operator)throw Error('Account changed. Reopen Orders.');
      const fresh=await this.orderSettings(id),keys=[...bool,...(difficulty?[difficulty]:[]),...whole,'interval_secs',...(id==='delegation'?['max_grants_per_scan']:[]),...(id==='response'?['autonomy','max_shots_per_hour']:[]),...(id==='sweep'?['min_send_alpha','keep_reserve_alpha','min_charge','max_sends_per_scan']:[])];if(keys.some(k=>fresh[k]!==before[k]))throw Error('Order settings changed. Reopen this Order before saving.');if(!current())throw Error('Order settings closed.');
      if(draft.enabled!==fresh.enabled){const state=await this.orders();const order=state?.orders?.find(o=>o.id===id);if(!order)throw Error('Order unavailable.');if(order.hold)throw Error('Resume the held Order before changing its enabled setting.');if(!current())throw Error('Order settings closed.');}
      const config={...fresh};for(const key of keys)config[key]=draft[key];
      const result=await read('mcp_config_set',{domain:'loop',payload:{loop:id,config}});if(result?.ok!==true)throw Error('Save was not confirmed. Refresh Orders before trying again.');
      try{const observed=await this.orderSettings(id);if(keys.some(k=>observed[k]!==config[k]))throw Error('Settings changed after saving.');return observed;}catch(error){throw Error('Save acknowledged, but current settings could not be confirmed. Refresh Orders before retrying. '+String(error.message||error));}
    },
    webAccess:async()=>{const data=await read('mcp_config_bundle');if(typeof data?.web_board?.enabled!=='boolean')throw Error('Web board settings unavailable.');return data.web_board;},
    async saveWebAccess(before,enabled,current){
      if(typeof enabled!=='boolean'||typeof before?.enabled!=='boolean')throw Error('Read web board settings before editing.');
      const fresh=await this.webAccess();if(!current())throw Error('Access settings closed.');
      if(fresh.enabled!==before.enabled)throw Error('Web board setting changed. Refresh before editing.');
      const result=await read('mcp_config_set',{domain:'web_board',payload:{enabled}});
      if(result?.ok!==true||result.web_board?.enabled!==enabled)throw Error('Web board change was not confirmed. Refresh before retrying.');
      return {...fresh,...result.web_board};
    },
    async saveRecoveryOrder(id,operator,before,enabled,current){
      const key={rebuild_losses:'auto_rebuild_losses',damage_control:'watchdog_remediate'}[id];
      if(!key||typeof enabled!=='boolean')throw Error('Invalid recovery Order.');
      const account=await this.armada(true);if(!operator||account.primary?.player_id!==operator)throw Error('Account changed. Reopen Orders.');
      const order=(await this.orders())?.orders?.find(o=>o.id===id);
      if(!order)throw Error('Order unavailable.');if(order.hold)throw Error('Resume this held Order before changing its switch.');
      if(!current())throw Error('Order settings closed.');
      const policies=await this.savePolicy(key,before,enabled,current);return policies[key];
    },
    automationPolicies:async()=>{const data=await read('mcp_config_bundle');if(!data?.policies||typeof data.policies!=='object'||Array.isArray(data.policies))throw Error('Policies unavailable.');return data.policies;},
    protection:()=>read('mcp_protect'),
    /* The menu-bar menu: what it can draw, what the player chose (mcp/tray.rs). */
    trayCatalogue:async()=>{const data=await read('mcp_tray_catalogue');if(!Array.isArray(data?.catalogue))throw Error('Menu bar readings unavailable.');return data.catalogue;},
    traySettings:async()=>{const tray=(await read('mcp_tray_catalogue'))?.settings;if(!tray||typeof tray.title!=='string'||!Array.isArray(tray.items)||typeof tray.rooms!=='boolean'||typeof tray.maps!=='boolean')throw Error('Menu bar settings unavailable.');return tray;},
    async saveTraySettings(settings){const result=await read('mcp_config_set',{domain:'tray',payload:settings});if(result?.ok!==true||!result.tray)throw Error('Menu bar change was not confirmed. Refresh before retrying.');return result.tray;},
    async savePolicy(name,before,enabled,current){
      if(typeof enabled!=='boolean')throw Error('Policy state must be on or off.');
      const fresh=await this.automationPolicies();if(!current())throw Error('Automation settings closed.');
      if(!Object.hasOwn(fresh,name)||fresh[name].enabled!==before.enabled||JSON.stringify(fresh[name].config)!==JSON.stringify(before.config))throw Error('Policy changed. Refresh before editing.');
      const orderId={auto_rebuild_losses:'rebuild_losses',watchdog_remediate:'damage_control'}[name];if(orderId){const order=(await this.orders())?.orders?.find(o=>o.id===orderId);if(!order)throw Error('Order unavailable.');if(order.hold)throw Error('Resume this held Order before changing its switch.');if(!current())throw Error('Automation settings closed.');}
      const result=await read('mcp_config_set',{domain:'policy',payload:{name,enabled}});if(result?.ok!==true)throw Error('Policy change was not confirmed. Refresh before retrying.');
      let saved;try{saved=await this.automationPolicies();}catch(error){throw Error('Policy change was acknowledged, but current settings could not be read. Refresh before retrying.');}if(saved[name]?.enabled!==enabled)throw Error('Policy state was not confirmed. Refresh before retrying.');return saved;
    },
    async saveProtection(before,enabled,current){
      if(typeof enabled!=='boolean'||typeof before?.protect_own!=='boolean')throw Error('Read protection before editing.');
      const fresh=await this.protection();if(!current())throw Error('Automation settings closed.');
      if(fresh?.protect_own!==before.protect_own)throw Error('Protection changed. Refresh before editing.');
      const saved=await read('mcp_protect_set',{protect_own:enabled});if(saved?.protect_own!==enabled)throw Error('Protection change was not confirmed. Refresh before retrying.');return saved;
    },
    desktopAlerts:async()=>{const data=await read('mcp_config_bundle');if(!data?.notifications)throw Error('Desktop alert settings unavailable.');return data.notifications;},
    async saveDesktopAlerts(before,change,current){
      const master=Object.hasOwn(change,'enabled');
      if(master?(typeof change.enabled!=='boolean'||Object.keys(change).length!==1):(typeof change.on!=='boolean'||Object.keys(change).length!==2||!!change.group===!!change.channel))throw Error('Choose one desktop alert setting.');
      const fresh=await this.desktopAlerts();if(!current())throw Error('Desktop alert settings closed.');
      const affected=d=>(d.channels||[]).filter(c=>change.group?c.group===change.group:c.key===change.channel);
      if(master){if(before.enabled!==fresh.enabled)throw Error('Desktop alert switch changed.');}
      else{const was=affected(before),now=affected(fresh);if(!now.length||was.length!==now.length||now.some(c=>was.find(r=>r.key===c.key)?.enabled!==c.enabled))throw Error('Desktop alert channels changed.');}
      const result=await read('mcp_config_set',{domain:'notify',payload:change}),saved=result?.notifications;
      if(result?.ok!==true||!saved||!Array.isArray(saved.channels)||(master?saved.enabled!==change.enabled:affected(saved).length!==affected(fresh).length||affected(saved).some(c=>c.enabled!==change.on)))throw Error('Desktop alert change was not confirmed.');
      return saved;
    },
    priceBook:()=>read('mcp_board_prices'),
    async savePrice(before,alpha,current){
      if(!/^struct:\d+$/.test(before.item)||alpha!==null&&(!Number.isFinite(alpha)||alpha<0))throw Error('Choose a Struct valuation of zero Alpha or more.');
      const data=await this.priceBook(),row=data?.rows?.find(r=>r.item===before.item);
      if(!current())throw Error('Price book closed.');
      if(!row||row.alpha!==before.alpha||row.at_ms!==before.at_ms)throw Error('Valuation changed. Refresh the price book.');
      const result=await read('mcp_board_prices_set',{item:before.item,alpha}),saved=result?.rows?.find(r=>r.item===before.item);
      if(!saved||saved.alpha!==alpha)throw Error('Valuation was not confirmed. Refresh before retrying.');
      return result;
    },
    engineSettings:async()=>{const bundle=await read('mcp_config_bundle');if(!bundle?.hash)throw Error('Hashing configuration unavailable.');return bundle.hash;},
    async saveEngineSettings(before,proposed,current){
      const keys=['enabled','engine_pref','difficulty_start','max_concurrent','auto_tune'];
      if(typeof proposed.enabled!=='boolean'||typeof proposed.auto_tune!=='boolean'||!['auto','cpu','gpu'].includes(proposed.engine_pref)||['difficulty_start','max_concurrent'].some(k=>!Number.isInteger(proposed[k])||proposed[k]<1||proposed[k]>64))throw Error('Choose an engine and whole-number limits from 1 to 64.');
      const changed=keys.filter(k=>before[k]!==proposed[k]);if(!changed.length)throw Error('No engine changes to save.');
      const fresh=await this.engineSettings();if(!current())throw Error('Engine settings closed.');
      if(changed.some(k=>fresh[k]!==before[k]))throw Error('Engine settings changed. Reload before saving.');
      const payload=Object.fromEntries(changed.map(k=>[k==='engine_pref'?'engine':k,proposed[k]]));
      const result=await read('mcp_config_set',{domain:'hash',payload});
      if(result?.ok!==true||!result.hash||changed.some(k=>result.hash[k]!==proposed[k]))throw Error('Engine change was not confirmed. Reload settings before retrying.');
      return result.hash;
    },
    notificationRoutes:()=>read('mcp_notify_routes'),
    async saveNotificationEdits(row,edits){
      const result=await read('mcp_notify_route_edit',{row,edits});
      const saved=result?.rows?.find(r=>r.row===row);
      if(!saved||!Object.entries(edits).every(([dest,{after}])=>{
        if(dest==='mute')return after===0?saved.mute_until_ms===null:Number.isFinite(saved.mute_until_ms)&&saved.mute_until_ms>Date.now();
        return dest==='sound'?saved.cue===after:saved.dests?.[dest]?.on===after;
      }))throw Error('Rule save could not be confirmed. Refresh to check the event.');
      return result;
    },
    async openReplicantChat(player){
      if(!/^1-\d{1,9}$/.test(player))throw Error('Select a Replicant.');
      const result=await read('matrix_open_as',{playerId:player});
      if(result?.player_id!==player)throw Error('The requested Comms window could not be confirmed.');
    },
    openChatWindow:()=>read('open_chat_window'),
    openSimulator:()=>read('simulator_open'),
    async analyzeRaid(planet){
      if(!/^2-\d{1,9}$/.test(planet))throw Error('Invalid planet.');
      const key='structs.sim.raid',request=JSON.stringify({planet,at_ms:Date.now()});localStorage.setItem(key,request);
      try{return await this.openSimulator();}catch(error){if(localStorage.getItem(key)===request)localStorage.removeItem(key);throw error;}
    },
    challengePlayer(player){
      if(!/^1-\d{1,9}$/.test(player))throw Error('A valid player ID is required.');
      return read('sim_address_open',{playerId:player});
    },
    appearance:()=>read('mcp_role_pfp_get'),
    async saveAppearance(plan,current){
      const parts=['background','arms','body','neck','head'];
      if(!['productive','bait','raider'].includes(plan.role)||!plan.config||parts.some(p=>plan.config[p]!==null&&(!Number.isInteger(plan.config[p])||plan.config[p]<1||plan.config[p]>window.StructsPfp.PFP_PART_COUNTS[p])))throw Error('Invalid appearance.');
      const account=await this.accountContext();if(!plan.operator||account?.player_id!==plan.operator)throw Error('Account changed.');
      const fresh=await this.appearance();if(parts.some(p=>fresh?.config?.[plan.role]?.[p]!==plan.before[p]))throw Error('Appearance changed in another window. Reopen this editor.');
      if(!current())throw Error('Appearance review closed.');
      const config=Object.fromEntries(parts.map(p=>[p,plan.config[p]]));
      const result=await read('mcp_role_pfp_set',{role:plan.role,config});
      if(result?.ok!==true||!Number.isInteger(result.restyling)||result.restyling<0||parts.some(p=>result.config?.[p]!==config[p]))throw Error('Native appearance response was not confirmed. Check activity before retrying.');
      return result;
    },
    simulation:(guildId,roomId,eventId)=>read('matrix_sim_thread',{guildId,roomId,eventId}),
    async openSimulation(review,role,current){
      const fresh=await this.simulation(review.guild_id,review.room_id,review.event_id);
      if(!current())throw Error('Simulation review closed.');
      if(fresh?.guild_id!==review.guild_id||fresh.room_id!==review.room_id||fresh.event_id!==review.event_id||fresh.me!==review.me||fresh.frame?.battle!==review.frame?.battle||fresh.author?.sender!==review.author?.sender||fresh.frame?.match!==review.frame?.match||fresh.frame?.block_ms!==review.frame?.block_ms)throw Error('Simulation context changed.');
      if(!window.ConsoleSimulationRoles(fresh).includes(role))throw Error('This simulation action is no longer available.');
      const args={guildId:fresh.guild_id,roomId:fresh.room_id,eventId:fresh.event_id,battle:fresh.frame.battle};
      if(role==='practice')return read('sim_challenge_open',args);
      return read('sim_live_join_open',{...args,matchRoom:fresh.frame.match,blockMs:fresh.frame.block_ms,host:fresh.author.sender,role});
    },
    workStatus:w=>read('matrix_work_status',{objectId:w.object,task:w.task,blockStart:w.block_start}),
    acceptWork:(guildId,roomId,offerEvent,w)=>read('matrix_work_accept',{guildId,roomId,offerEvent,objectId:w.object,task:w.task,blockStart:w.block_start,targetId:w.target||null}),
    accountContext:()=>read('desktop_account_context'),
    openAccount:(section='account')=>read('desktop_account_open',{section}),
    exportAccountKey:playerId=>read('desktop_account_export',{playerId}),
    infusions:()=>read('mcp_infusions'),
    autoInfusion:async()=>{const data=await read('mcp_config_bundle');return data?.loops?.infuse;},
    async saveAutoInfusion(operator,original,proposed,current=()=>true){
      const keys=['enabled','keep_grams','interval_secs','target_builds','keep_powered_migrated'];
      if(typeof proposed.enabled!=='boolean'||!Number.isSafeInteger(proposed.keep_grams)||proposed.keep_grams<0||!Number.isSafeInteger(proposed.interval_secs)||proposed.interval_secs<60||!Number.isInteger(proposed.target_builds)||proposed.target_builds<0||proposed.target_builds>4294967295||proposed.keep_powered_migrated!==original.keep_powered_migrated)throw Error('Invalid infusion settings.');
      const account=await this.accountContext();if(!operator||account?.player_id!==operator)throw Error('Account changed.');
      const fresh=await this.autoInfusion();if(!fresh||keys.some(k=>fresh[k]!==original[k]))throw Error('Infuse settings changed in another window.');
      const order=(await this.orders())?.orders?.find(o=>o.id==='infuse');if(!order)throw Error('Infuse Order state unavailable.');if(order.hold&&fresh.enabled!==proposed.enabled)throw Error('Resume the held Infuse Order before changing its enabled setting.');if(!current())throw Error('Infuse settings closed.');
      const config={...fresh,enabled:proposed.enabled,keep_grams:proposed.keep_grams,interval_secs:proposed.interval_secs,target_builds:proposed.target_builds};
      const result=await read('mcp_config_set',{domain:'loop',payload:{loop:'infuse',config}});
      if(result?.ok!==true||keys.some(k=>result.loops?.infuse?.[k]!==config[k]))throw Error('Saved settings could not be confirmed.');
      return result;
    },
    previewInfusion:plan=>read('mcp_infusion_preview',{op:plan.op||'infuse',address:plan.address,destinationId:plan.reactor,targetId:plan.target||null,amountUalpha:plan.amount}),
    async restartReactor(plan){
      try{const account=await this.accountContext();if(account.player_id!==plan.operator)throw Error('Account changed. Reopen Energy.');const data=await this.infusions();if(data.player_id!==plan.operator||!data.reactors?.some(row=>row.id===plan.reactor&&row.validator===plan.validator))throw Error('Reactor details changed. Refresh Energy.');}catch(error){const refusal=new Error(String(error.message||error));refusal.beforeSubmission=true;throw refusal;}
      return read('mcp_infusion_restart',{reactorId:plan.reactor});
    },
    async cancelDefusion(plan){
      try{const account=await this.accountContext();if(account.player_id!==plan.operator)throw Error('Account changed. Reopen Energy.');
      if(!Number.isSafeInteger(plan.amount)||plan.amount<=0||!/^[1-9]\d*$/.test(plan.row.creation_height))throw Error('Invalid defusion amount or entry.');
      const data=await this.infusions();if(data?.player_id!==plan.operator||!Array.isArray(data.pending))throw Error('Pending defusions unavailable.');
      const fresh=data.pending.find(row=>row.address===plan.row.address&&row.validator===plan.row.validator&&row.creation_height===plan.row.creation_height);
      if(!fresh||fresh.player_id!==plan.row.player_id||fresh.amount_ualpha!==plan.row.amount_ualpha||plan.amount>fresh.amount_ualpha)throw Error('Defusion changed or is no longer pending. Refresh Energy.');
      }catch(error){const refusal=new Error(String(error.message||error));refusal.beforeSubmission=true;throw refusal;}
      return read('mcp_infusion_cancel_defusion',{address:plan.row.address,validator:plan.row.validator,creationHeight:plan.row.creation_height,amountUalpha:plan.amount});
    },
    infuse(plan){return this.changeInfusion({...plan,op:'infuse'});},
    async changeInfusion(plan){
      try {if(!['infuse','defuse','migrate'].includes(plan.op))throw Error('Unknown infusion action.');const account=await this.accountContext();if(!plan.operator||account.player_id!==plan.operator)throw Error('Account changed. Reopen Energy.');
      const fresh=await this.previewInfusion(plan);if(fresh?.ok!==true)throw Error(fresh?.refusal||'Infusion is unavailable.');
      if(fresh.op!==plan.op||fresh.player_id!==plan.holder||fresh.amount_ualpha!==plan.amount||fresh.validator!==plan.preview.validator||JSON.stringify(fresh.facts)!==JSON.stringify(plan.preview.facts)||JSON.stringify(fresh.warnings)!==JSON.stringify(plan.preview.warnings))throw Error('Infusion estimate changed. Review the amount and destination again.');
      }catch(error){const refusal=new Error(String(error.message||error));refusal.beforeSubmission=true;throw refusal;}
      return plan.op==='migrate'?read('mcp_infusion_migrate',{address:plan.address,fromReactorId:plan.reactor,toReactorId:plan.target,amountUalpha:plan.amount}):read(plan.op==='defuse'?'mcp_infusion_defuse':'mcp_infusion_infuse',{address:plan.address,reactorId:plan.reactor,amountUalpha:plan.amount});
    },
    async watchRaid(planetId,handler,fleetId){
      const target=fleetId?{fleetId}:{planetId};
      const event=window.__TAURI__?.event;if(!event?.listen)throw Error('Desktop event connection unavailable.');
      const web=window.__BOARD_WEB__===true,label=(web?'board:web-':'board:console-')+crypto.randomUUID().replaceAll('-','').slice(0,24),stops=[];
      let stopped=false,timer=null,renewing=false;
      const unlisten=()=>{stops.splice(0).forEach(stop=>stop());if(timer!==null)clearInterval(timer);timer=null;};
      const stop=async()=>{if(stopped)return;stopped=true;unlisten();await read('mcp_raid_view_unwatch',{...target,label});};
      async function renew(){
        if(stopped||renewing)return;renewing=true;
        try{const result=await read('mcp_raid_view_watch',{...target,label});if(result?.ok!==true)throw Error('Watch acknowledgement unavailable.');
          // A stopped view may have an in-flight renewal: release its late lease too.
          if(stopped)await read('mcp_raid_view_unwatch',{...target,label});
        }catch(error){if(!stopped){stopped=true;unlisten();handler('raid-detached',{ended:true,reason:String(error.message||error)});await read('mcp_raid_view_unwatch',{...target,label}).catch(()=>{});}}
        finally{renewing=false;}
      }
      try {for(const kind of ['raid-snapshot','raid-delta','raid-detached','raid-log','raid-target-moved','raid-attacks'])stops.push(await event.listen(kind+'::'+label,e=>{if(!stopped)handler(kind,kind==='raid-snapshot'?observedRaid(e.payload):e.payload);}));
        const result=await read('mcp_raid_view_watch',{...target,label});if(result?.ok!==true)throw Error('Watch acknowledgement unavailable.');
        if(web)timer=setInterval(renew,20000);
      }catch(error){stopped=true;unlisten();await read('mcp_raid_view_unwatch',{...target,label}).catch(()=>{});throw error;}
      stop.label=label;
      return stop;
    },
    watchFleet(fleetId,handler){return this.watchRaid(null,handler,fleetId);},
    async ownedPlayer(player){
      if(!/^1-\d{1,9}$/.test(player))throw Error('An exact player ID is required.');
      const roster=await read('mcp_roster',{refreshIfOlderMs:120000});
      if(!Array.isArray(roster?.rows))throw Error('Owned roster unavailable.');
      return roster.rows.some(row=>row.player_id===player);
    },
    latestSweep:operator=>read('mcp_latest_sweep',{operator}),
    sweepPreview:(players,args)=>read('mcp_mass_action',{request:{action:'sweep_alpha',mode:'dry_run',players,args}}),
    sweepNow:(players,args,plan)=>read('mcp_mass_action',{request:{action:'sweep_alpha',mode:'execute',players,args,plan}}),
    async sweepEvents(handler){
      const event=window.__TAURI__?.event;
      if(!event?.listen)return ()=>{};
      const subscriptions=await Promise.allSettled(['board-mass-progress','board-mass-done'].map(
        name=>event.listen(name,e=>handler(name,e.payload))));
      return ()=>subscriptions.forEach(r=>{if(r.status==='fulfilled')r.value();});
    },
    async canExplore(player){
      const roster=await read('mcp_roster',{refreshIfOlderMs:120000});
      if(!Array.isArray(roster?.rows))throw Error('Owned roster unavailable.');
      const primary=roster.rows.find(row=>row.role==='primary')?.player_id;
      const row=roster.rows.find(row=>row.player_id===player);
      if(!primary || !row || row.err || row.planet_id)return false;
      /* Your own player explores through its own signer; a replicant through its held key. */
      return player===primary || (Number.isInteger(row.index) && row.index>0 && ['bait','productive','raider'].includes(row.role));
    },
    explorePlayer:player=>read('terminal_player_explore',{player}),
    fleetPosition:player=>{if(!/^1-\d{1,9}$/.test(player))return Promise.reject(Error('An exact player ID is required.'));return read('terminal_fleet_where',{player});},
    async moveFleet({player,before,destination},current){
      if(!/^2-\d{1,9}$/.test(destination))throw Error('An exact destination planet is required.');
      if(!current())throw Error('Movement review closed.');
      const fresh=await this.fleetPosition(player);
      if(before.locally_held===false||fresh.locally_held===false)throw Error('This player is unavailable for local fleet movement.');
      if(fresh.player!==player||before.player!==player||!/^9-\d{1,9}$/.test(fresh.fleet_id)||['fleet_id','at','home','is_primary'].some(key=>fresh[key]!==before[key]))throw Error('Fleet position changed. Review again.');
      if(!current())throw Error('Movement review closed.');
      return read('terminal_fleet_move',{player,destination});
    },
    fleetState:fleetId=>read('mcp_raid_state',{fleetId}).then(observedRaid),
    raids:()=>read('mcp_raids'),
    /* The roster as it is held now: no sweep is started. */
    rosterNow:()=>read('mcp_roster'),
    openMap:(id,structId,warningRoute)=>{
      const target=id.startsWith('2-')?{planetId:id}:{fleetId:id};
      if(structId!=null)target.structId=structId;
      if(warningRoute)target.warningRoute=warningRoute;
      return read('mcp_raid_view_open',target);
    },
    raidState:planetId=>read('mcp_raid_state',{planetId}).then(observedRaid),
    submitPlanetBuild:({player,type,ambit,slot})=>read('mcp_struct_act',{
      player,exactPlayer:true,action:'build',args:{struct_type:type,ambit,slot}
    }),
    rallyActivity:(planetId,fromMs,toMs,page)=>read('mcp_rally_activity',{planetId,fromMs,toMs,page}),
    raidLog:planetId=>read('mcp_raid_log',{planetId,limit:200}),
    clusterSigning:()=>read('crew_submit_config'),
    async saveClusterSigning(operator,original,proposed){
      const account=await this.armada(true);if(account.primary?.player_id!==operator)throw Error('Account changed. Reopen the review.');
      const fresh=await this.clusterSigning();if(JSON.stringify(fresh.config)!==JSON.stringify(original))throw Error('Signing settings changed in another window.');
      const result=await read('crew_submit_set',{config:proposed});if(result?.ok!==true || result.config?.enabled!==proposed.enabled || result.config?.max_per_hour!==proposed.max_per_hour)throw Error('Signing acknowledgement unavailable.');return result;
    },
    async saveClusterConfig(operator,original,proposed){
      const account=await this.armada(true);if(account.primary?.player_id!==operator)throw Error('Account changed. Reopen the review.');
      const fresh=await this.clusterConfig();if(JSON.stringify(fresh.config)!==JSON.stringify(original))throw Error('Allocation settings changed in another window.');
      const result=await read('crew_work_set',{config:proposed});if(result?.ok!==true || !result.config)throw Error('Save acknowledgement unavailable.');
      if(Object.keys(proposed).some(key=>JSON.stringify(result.config[key])!==JSON.stringify(proposed[key])))throw Error('Saved allocation differs from the reviewed values.');return result;
    },
    clusterPaymentRecord:(roomId,paymentId)=>read('crew_ledger',{roomId,paymentId}),
    clusterLedger:room=>read('crew_ledger',room?{roomId:room}:{}),
    async clusterContribute(plan){
      const fresh=await this.cluster();if(fresh.player_id!==plan.operator)throw Error('Account changed. Reopen the review.');
      let command,args,key;
      if(plan.kind==='guild'){if(fresh.guild_id!==plan.target)throw Error('Guild changed. Reopen the review.');command='crew_help_guild';args={guildId:plan.target,openMyWork:false};key='guild_id';}
      else if(plan.kind==='player'){command='crew_help_player';args={playerId:plan.target,openMyWork:false};key='player_id';}
      else if(['guild_open','guild_close'].includes(plan.kind)){command=plan.kind==='guild_open'?'crew_open_guild':'crew_close_guild';const link=fresh.links?.find(l=>l.kind==='guild'&&l.subject===plan.target);args={guildId:plan.target,...(link?{roomId:link.crew_id}:{}),...(plan.kind==='guild_open'?{rank:plan.rank}: {})};key='guild_id';}
      else if(['grant','revoke'].includes(plan.kind)){command='crew_'+plan.kind;args={helperPlayerId:plan.target};key=plan.kind==='grant'?'granted':'revoked';}
      else throw Error('Unknown contribution action.');
      const result=await read(command,args);if(result?.ok!==true || result[key]!==plan.target)throw Error('Action acknowledgement unavailable.');return result;
    },
    async settleCluster(operator,room,plan){
      const account=await this.armada(true);if(account.primary?.player_id!==operator)throw Error('Account changed. Reopen the review.');
      const fresh=await this.clusterLedger(room);if(JSON.stringify(fresh.plan)!==JSON.stringify(plan))throw Error('Payment plan changed. Reopen the review.');
      const result=await read('crew_settle',{roomId:room});if(!Array.isArray(result?.paid))throw Error('Settlement response unavailable.');return result;
    },
    saveRewardTerms:edit=>read('crew_reward_edit',{edit}),
    clusterCrews:()=>read('crew_list'),
    async clusterPreview(operator,roomId){
      const before=await this.clusterCrews(),crew=before?.crews?.find(c=>c.room_id===roomId);
      if(!operator||before?.player_id!==operator||!crew)throw Error('Account or contribution changed. Reopen Cluster.');
      const preview=await read('crew_work_preview',{roomId});
      const after=await this.clusterCrews();if(after?.player_id!==operator||JSON.stringify(after.crews?.find(c=>c.room_id===roomId))!==JSON.stringify(crew))throw Error('Account or contribution changed while reading. Refresh Cluster.');
      if(!Array.isArray(preview?.mine)||!Array.isArray(preview.members)||!Number.isSafeInteger(preview.block)||preview.block<=0)throw Error('Work preview was not returned.');return preview;
    },
    async stopClusterContribution(operator,before,current){
      const fresh=await this.clusterCrews();if(!operator||fresh?.player_id!==operator)throw Error('Account changed. Reopen the review.');
      const crew=fresh.crews?.find(c=>c.room_id===before.room_id);if(!crew||JSON.stringify(crew)!==JSON.stringify(before))throw Error('Contribution settings or permissions changed. Reopen the review.');
      if(!current())throw Error('Contribution review closed.');
      const result=await read('crew_stop',{crewId:before.room_id});if(result?.ok!==true)throw Error('Native stop acknowledgement unavailable.');return result;
    },
    cluster:()=>read('crew_links'),
    clusterConfig:()=>read('crew_work_config'),
    async armada(fresh = false) {
      const [roster, profiles] = await Promise.all([
        read('mcp_roster', {refreshIfOlderMs:fresh ? 0 : 120000}), read('mcp_profiles_get')
      ]);
      if (!roster || !Array.isArray(roster.rows) || !profiles || !Array.isArray(profiles.profiles)) throw new Error('Armada records were not returned.');
      const registry=new Map((Array.isArray(profiles.assignments)?profiles.assignments:[]).filter(Boolean).map(entry=>[entry.player_id,entry]));
      const rows=roster.rows.filter(row=>row.player_id&&row.role!=='primary').map(row=>{
        const entry=registry.get(row.player_id);
        if(!entry||(entry.profile!==null&&typeof entry.profile!=='string'))return row;
        return {...row,assignedProfile:entry.profile,profile:entry.profile,behaviour:entry.profile||entry.role||row.role};
      });
      return {primary:roster.rows.find(r => r.role === 'primary'), rows, profiles:profiles.profiles.filter(p => p.id && p.id !== 'founder'), catalog:Array.isArray(profiles.catalog)?profiles.catalog:[], slots:Number(profiles.slots_per_ambit)||4, freshness:{readAt:roster.read_at_ms,rosterAt:roster.refreshed_at_ms,refreshing:roster.refreshing,perception:roster.perception,streamCurrent:roster.native_stream_current,perceptionRefreshing:roster.perception_refreshing}};
    },
    async assign(plan,changed){
      const busy=()=>new Error('An assignment batch is running for this account. Wait for it to finish, then review again.');
      if(navigator.locks?.request){
        return navigator.locks.request('structs.console.assignment.'+plan.operator,{ifAvailable:true},lock=>{
          if(!lock)throw busy();
          return assignBatch(this,plan,changed,true);
        });
      }
      if(localAssignments.has(plan.operator))throw busy();
      localAssignments.add(plan.operator);
      try{return await assignBatch(this,plan,changed);}
      finally{localAssignments.delete(plan.operator);}
    },
    async recoverAssignment(operator,id){
      if(!navigator.locks?.request)throw Error('This window cannot verify whether the batch is still running.');
      const key='structs.console.assignment.'+operator;
      return navigator.locks.request(key,{ifAvailable:true},lock=>{
        if(!lock)throw Error('The assignment batch is still running in another window.');
        const saved=JSON.parse(localStorage.getItem(key)||'null');
        if(!id||saved?.id!==id||saved.operator!==operator||!Array.isArray(saved.rows))
          throw Error('The latest assignment report changed. Refresh Armada.');
        if(!saved.finished){
          if(!saved.windowLocked)throw Error('This report has no cross-window batch record.');
          saved.finished=true;
          localStorage.setItem(key,JSON.stringify(saved));
        }
        return saved;
      });
    },
    async assignmentForRequest(player, requestId, expectedOperator){
      if(!/^1-\d{1,9}$/.test(player)||!requestId)return null;
      const operator=(await this.accountContext())?.player_id;
      if(!operator||(expectedOperator&&expectedOperator!==operator))return null;
      const match=batch=>batch?.operator===operator&&batch.id&&Array.isArray(batch.rows)&&batch.rows.some(row=>
        row.id===player&&row.requestId===requestId&&['Confirmed','Unconfirmed'].includes(row.state));
      const latest=localStorage.getItem('structs.console.assignment.'+operator);
      if(latest){
        try{
          const batch=JSON.parse(latest);
          if(match(batch))return batch;
        }catch{/* Older reports can still be read if the latest snapshot is damaged. */}
      }
      return this.assignmentHistory(operator).find(match)||null;
    },
    assignmentHistory(operator){
      try{
        const reports=JSON.parse(localStorage.getItem('structs.console.assignment.'+operator+'.history')||'[]');
        return Array.isArray(reports)?reports.filter(r=>r?.operator===operator&&r.id&&Array.isArray(r.rows)).slice(0,9):[];
      }catch{return [];}
    },
    profiles: () => read('mcp_profiles_get'),
    async currentAssignments(operator){
      const checkAccount=async()=>{
        const account=await this.accountContext();
        if(!operator||account?.player_id!==operator)throw Error('The active account differs from this batch.');
      };
      await checkAccount();
      const registry=await this.profiles();
      await checkAccount();
      if(!Array.isArray(registry?.assignments))throw Error('The assignment registry was unavailable.');
      return registry.assignments;
    },
    async saveProfile(original, proposed, operator) {
      const current=await this.armada(true);
      if(!operator || current.primary?.player_id!==operator)throw new Error('Account changed. Reopen the editor.');
      const latest=current.profiles.find(p=>p.id===original.id);
      if(!latest?.document || JSON.stringify(latest.document)!==JSON.stringify(original.document))throw new Error('Behaviour changed since this editor opened. Reopen it before saving.');
      if(proposed.id!==original.id && current.profiles.some(p=>p.id===proposed.id))throw new Error('That Behaviour ID already exists. Choose another ID.');
      if(latest.builtin && proposed.id===original.id)throw new Error('Built-in Behaviours need a new ID.');
      const result=await read('mcp_config_set',{domain:'profile',payload:{action:'save',id:proposed.id,profile:proposed,request_id:crypto.randomUUID()}});
      if(result?.ok!==true)throw new Error('Save acknowledgement unavailable. Refresh Behaviours before trying again.');
      return result;
    },
    /* Armada ▸ Behaviours: delete one of your own. Refused while any replicant still holds it (the app's own delete
       does not check), and for a built-in. */
    async deleteProfile(original, operator) {
      const current=await this.armada(true);
      if(!operator || current.primary?.player_id!==operator)throw new Error('Account changed. Reopen Behaviours.');
      const latest=current.profiles.find(p=>p.id===original.id);
      if(!latest)throw new Error('That Behaviour is already gone.');
      if(latest.builtin)throw new Error('A built-in Behaviour cannot be deleted.');
      const holders=current.rows.filter(r=>(r.behaviour||r.profile||r.role)===original.id).length;
      if(holders)throw new Error(holders+(holders===1?' replicant still holds':' replicants still hold')+' this Behaviour. Set them to another first.');
      const result=await read('mcp_config_set',{domain:'profile',payload:{action:'delete',id:original.id,request_id:crypto.randomUUID()}});
      if(result?.ok!==true)throw new Error('Delete acknowledgement unavailable. Refresh Behaviours before trying again.');
      return result;
    },
    async saveReplicationMix(plan, changed) {
      const current=await this.armada(true);
      if(!plan.operator || current.primary?.player_id!==plan.operator)throw new Error('Account changed. Reopen replication controls.');
      const weights=current.profiles.map(p=>[p.id,p.replication_weight]).sort();
      if(JSON.stringify(weights)!==JSON.stringify(plan.before.map(p=>[p.id,p.weight]).sort()))throw new Error('Replication mix changed. Reopen the review.');
      if(plan.rows.some(r=>!Number.isFinite(r.weight) || r.weight<0 || r.weight>100 || !current.profiles.some(p=>p.id===r.id)))throw new Error('Invalid replication weight.');
      const report={operator:plan.operator,at:Date.now(),rows:plan.rows.map(r=>({...r,state:'Not attempted'}))};
      const save=()=>{localStorage.setItem('structs.console.replication.'+plan.operator,JSON.stringify(report));changed(report);};
      save();
      for(const row of report.rows){
        const observed=await this.armada(true);
        if(observed.primary?.player_id!==plan.operator)throw new Error('Account changed; remaining weights were not attempted.');
        const expected=new Map(plan.before.map(p=>[p.id,p.weight]));
        report.rows.filter(r=>r.state==='Confirmed').forEach(r=>expected.set(r.id,r.weight));
        if(observed.profiles.length!==expected.size || observed.profiles.some(p=>expected.get(p.id)!==p.replication_weight))throw new Error('Replication mix changed; remaining weights were not attempted.');
        row.state='Unconfirmed';row.requestId=crypto.randomUUID();row.tracePlayer=plan.operator;save();
        try{const result=await read('mcp_config_set',{domain:'profile',payload:{action:'weight',id:row.id,weight:row.weight,request_id:row.requestId,player:row.tracePlayer}});
          if(result?.ok!==true)throw new Error('Save acknowledgement unavailable.');row.state='Confirmed';
        }catch(e){row.error=String(e.message || e);}
        save();if(row.state==='Unconfirmed')break;
      }
      return report;
    },
    capacity: requestId => read('terminal_replication',requestId?{requestId}:{}),
    watchReplication(handler){
      return window.__TAURI__?.event?.listen?.('replication',event=>handler(event.payload));
    },
    replicantSignup:request=>read('console_replicant_signup',{request}),
    queueBirths: request => read('mcp_queue_replication',{request}),
    async saveReplicationLimits(operator,expected,limits,current){
      if(!operator||!current())throw Error('Reopen replication controls for the acting player.');
      const result=await read('mcp_config_set',{domain:'replication_limits',payload:{operator,expected,limits}});
      if(result?.ok!==true||Object.keys(limits).some(key=>result.limits?.[key]!==limits[key])){
        throw Error('Save unconfirmed. Read current limits before trying again.');
      }
    },
    /* Replicate's own switch (Armada ▸ Behaviours ▸ Make more): the loop's whole config as it stands, with `enabled` alone changed.
       Refused while the Order is held (a hold is resumed, not switched) or when the switch is not where the screen read it. */
    async setReplicateSwitch(operator,expected,on,current){
      if(typeof expected!=='boolean'||typeof on!=='boolean'||expected===on)throw Error('Read Replicate before switching it.');
      const account=await this.accountContext();if(!operator||account?.player_id!==operator)throw Error('Account changed. Reopen Replicate.');
      const [bundle,state]=await Promise.all([read('mcp_config_bundle'),read('mcp_orders_status')]);
      const fresh=bundle?.loops?.replicate;if(!fresh||typeof fresh.enabled!=='boolean')throw Error('Replicate settings unavailable.');
      if(fresh.enabled!==expected)throw Error('Replicate changed. Read it again before switching.');
      const order=state?.orders?.find(o=>o.id==='replicate');if(!order)throw Error('Order unavailable.');if(order.hold)throw Error('Resume the held Order before switching it.');
      if(!current())throw Error('Replicate closed.');
      const result=await read('mcp_config_set',{domain:'loop',payload:{loop:'replicate',config:{...fresh,enabled:on}}});if(result?.ok!==true)throw Error('Switch was not confirmed. Read Replicate before trying again.');
      const observed=(await read('mcp_config_bundle'))?.loops?.replicate;if(observed?.enabled!==on)throw Error('Switch acknowledged, but Replicate still reads '+(observed?.enabled?'on':'off')+'. Read it again.');
      return observed;
    },
    async changeOrder(plan) {
      if(orderMutation)throw new Error('Another Order change is still pending.');
      if(!['hold','resume'].includes(plan.action) || !plan.order?.id)throw new Error('Invalid Order action.');
      orderMutation=true;
      try{
        const [roster,status]=await Promise.all([read('mcp_roster',{refreshIfOlderMs:0}),read('mcp_orders_status')]);
        if(!plan.operator || roster?.rows?.find(r=>r.role==='primary')?.player_id!==plan.operator)throw new Error('Account changed. Reopen Orders.');
        const latest=status?.orders?.find(r=>r.id===plan.order.id);
        if(!latest || latest.on!==plan.order.on || JSON.stringify(latest.hold)!==JSON.stringify(plan.order.hold) || (latest.state==='holding')!==(plan.order.state==='holding'))throw new Error('Order changed. Refresh Orders and review again.');
        if((plan.action==='resume')!==(latest.state==='holding'))throw new Error('Order action no longer applies.');
        const result=await read(plan.action==='hold'?'mcp_orders_hold':'mcp_orders_resume',plan.action==='hold'?{scope:{ids:[latest.id]}}:{ids:[latest.id]});
        const ids=result?.[plan.action==='hold'?'held':'resumed'];
        if(!Array.isArray(ids) || !ids.includes(latest.id))throw new Error('Order acknowledgement unavailable. Refresh Orders before trying again.');
        return result;
      }finally{orderMutation=false;}
    },
    async reviseOrder(plan) {
      if(orderMutation)throw new Error('Another Order change is still pending.');
      if(!['undo','redo'].includes(plan.action) || !Number.isSafeInteger(plan.revision?.rev))throw new Error('Invalid revision action.');
      orderMutation=true;
      try{
        const [roster,history]=await Promise.all([read('mcp_roster',{refreshIfOlderMs:0}),this.orderHistory(plan.order)]);
        if(!plan.operator || roster?.rows?.find(r=>r.role==='primary')?.player_id!==plan.operator)throw new Error('Account changed. Reopen Orders.');
        const latest=history?.revisions?.find(r=>r.rev===plan.revision.rev);
        if(!latest || latest.order_id!==plan.order || latest[plan.action]?.rev!==plan.revision[plan.action]?.rev || !latest[plan.action] || JSON.stringify(latest.changes)!==JSON.stringify(plan.revision.changes))throw new Error('Revision changed or is no longer available. Refresh Orders.');
        const result=await read(plan.action==='undo'?'mcp_orders_revert':'mcp_orders_redo',{rev:latest[plan.action].rev});
        if(!Number.isSafeInteger(result?.rev) || result.order_id!==plan.order || !Array.isArray(result.changes))throw new Error('Revision acknowledgement unavailable. Refresh Orders before trying again.');
        return result;
      }finally{orderMutation=false;}
    },
    async postObjectMessage({network,room,ping,current,threadRoot}){
      try{
        const status=await this.commsStatus(network.guild_id);
        const session=status?.networks?.find(n=>n.guild_id===network.guild_id);
        if(!session?.logged_in || !network.user_id || session.user_id!==network.user_id)throw Error('Comms account changed.');
        const directory=await this.commsRooms(network.guild_id);
        const target=directory?.rooms?.find(r=>r.room_id===room.room_id);
        if(!target?.joined || target.encrypted || target.replaced_by || target.superseded)throw Error('This room is unavailable for posting.');
        if(!current())throw Error('Message review closed.');
      }catch(error){throw Object.assign(Error(String(error.message||error)),{beforePost:true});}
      const target={guild_id:network.guild_id,room:room.room_id,kind:ping.kind,subject:ping.subject,refs:ping.refs,
        words:ping.note,expected_actor:network.user_id};
      let result;
      if(threadRoot!==undefined){
        if(typeof threadRoot!=='string'||!/^\$\S+$/.test(threadRoot)||ping.comparison)throw Object.assign(Error('Invalid thread message.'),{beforePost:true});
        result=await read('matrix_thread_ping_post',{...target,thread_root:threadRoot});
        if(result?.posted===false)throw Object.assign(Error(result.reason||'Thread is unavailable.'),{beforePost:true});
        if(result?.thread_root!==threadRoot)throw Error('Thread post acknowledgement unavailable.');
      }else result=await read('matrix_ping_post',{...target,...(ping.comparison?{comparison:ping.comparison}:{})});
      if(!result?.event_id || result.room_id!==room.room_id || result.guild_id!==network.guild_id)throw Error('Post acknowledgement unavailable.');
      if(ping.comparison&&!result.ping?.comparison)throw Error('Message posted without its comparison. Check the room and desktop version.');
      return result;
    },
    async commsSend(plan){
      try{
        const state=await this.commsStatus(plan.guildId),net=state?.networks?.find(n=>n.guild_id===plan.guildId);
        if(!net?.logged_in || !plan.userId || net.user_id!==plan.userId)
          throw Error('Comms account changed. Refresh before sending.');
      }catch(error){
        const refusal=new Error(String(error?.message||error));refusal.beforeSubmission=true;throw refusal;
      }
      const mentions=plan.mentions?.length?{mentions:plan.mentions}:{};
      const message={guildId:plan.guildId,roomId:plan.roomId,body:plan.body,expectedActor:plan.userId,...mentions,...(plan.roomMentionsOnly?{roomMentionsOnly:true}:{})};
      const replyTo=plan.reply?{eventId:plan.reply.event_id,sender:plan.reply.sender,body:plan.reply.body}:null;
      let result;
      if(plan.threadRoot){
        message.eventId=plan.threadRoot;
        result=replyTo?await read('matrix_thread_reply',{...message,replyTo}):await read('matrix_sim_reply',message);
      // `/me` is an emote (matrix_send's allowlist: m.text, m.emote, m.notice); everything else is plain text.
      }else result=await read('matrix_send',{...message,msgtype:plan.kind==='emote'?'m.emote':'m.text',replyTo});
      if(!result?.event_id)throw new Error('Message acknowledgement unavailable.');return result;
    },
    async commsReact(plan){
      try{
        const state=await this.commsStatus(plan.guildId),net=state?.networks?.find(n=>n.guild_id===plan.guildId);
        if(!net?.logged_in || !plan.userId || net.user_id!==plan.userId)throw Error('Comms account changed. Refresh before reacting.');
        if(plan.current && !plan.current())throw Error('The conversation changed. Reopen the message.');
      }catch(error){
        throw Object.assign(new Error(String(error?.message||error)),{beforeSubmission:true});
      }
      const result=await read('matrix_react',{guildId:plan.guildId,roomId:plan.roomId,eventId:plan.eventId,key:plan.key,on:plan.on,expectedActor:plan.userId});
      if(result?.ok!==true || !Array.isArray(result.reactions))throw new Error('Reaction acknowledgement unavailable.');return result;
    },
    async commsModerate(plan){
      if(!['edit','remove','pin','unpin'].includes(plan.action))throw new Error('Unknown message action.');
      const state=await this.commsStatus(plan.guildId),net=state?.networks?.find(n=>n.guild_id===plan.guildId);
      if(!net?.logged_in || !plan.userId || net.user_id!==plan.userId)throw new Error('Comms account changed. Refresh before continuing.');
      const rooms=await this.commsRooms(plan.guildId),room=rooms?.rooms?.find(r=>r.room_id===plan.roomId);
      if(!room?.joined)throw new Error('This account is no longer in the room.');
      if(plan.current&&!plan.current())throw Object.assign(Error('The reviewed message changed. Reopen its actions.'),{beforeSubmit:true});
      if(plan.action==='edit'){
        if(plan.sender!==net.user_id||room.encrypted||room.replaced_by||room.superseded||!plan.eventId?.startsWith('$')||
           !['text','emote'].includes(plan.kind)||!plan.body?.trim()||!plan.current())throw Error('Message is no longer available to edit.');
        const result=await read('matrix_edit',{guildId:plan.guildId,roomId:plan.roomId,eventId:plan.eventId,expectedActor:plan.userId,body:plan.body,msgtype:plan.kind==='emote'?'m.emote':null});
        if(result?.ok!==true||!result.event_id)throw Error('Edit acknowledgement unavailable.');
        return result;
      }
      if(plan.action==='remove' && plan.sender!==net.user_id && room.can_redact_others!==true)throw new Error('Message removal permission is unavailable.');
      if(plan.action!=='remove' && room.can_pin_messages!==true)throw new Error('Pin permission is unavailable.');
      const args={guildId:plan.guildId,roomId:plan.roomId,eventId:plan.eventId,expectedActor:plan.userId};
      const result=await read(plan.action==='remove'?'matrix_redact':'matrix_pin',plan.action==='remove'?{...args,reason:plan.reason||null}:{...args,pin:plan.action==='pin'});
      if(result?.ok!==true)throw new Error('Message action acknowledgement unavailable.');return result;
    },
    objectRecords:ids=>read('mcp_object_records',{ids}),
    objectSummaries: ids => read('matrix_refs',{ids}),
    assignmentTrace: (player,requestId) => read('mcp_assignment_trace',{player,request_id:requestId}),
    objectActivity: subject => read('mcp_feed_lines',{subject,limit:100}),
    async watchComms(handler){
      const event=window.__TAURI__?.event;if(!event?.listen)throw Error('Desktop event connection unavailable.');
      const names=['matrix::timeline','matrix::edited','matrix::redacted','matrix::rooms','matrix::sync_health','matrix::reactions','matrix::state'];
      const subscriptions=await Promise.allSettled(names.map(name=>event.listen(name,e=>handler(name,e.payload))));
      const stop=()=>subscriptions.forEach(r=>{if(r.status==='fulfilled')r.value();});
      if(subscriptions.some(r=>r.status==='rejected')){stop();throw Error('Comms update connection unavailable.');}return stop;
    },
    commsSearch: (guildId,roomId,query,nextBatch,expectedActor) => read('matrix_search',{guildId,roomId,query,nextBatch:nextBatch || null,expectedActor}),
    commsContext: (guildId,roomId,eventId,expectedActor) => read('matrix_message_context',{guildId,roomId,eventId,expectedActor}),
    commsContextPage: (guildId,roomId,eventId,direction,cursor,expectedActor) => read('matrix_message_context',{guildId,roomId,eventId,direction,cursor,expectedActor}),
    commsRoles: (guildId,roomId) => read('matrix_room_roles',{guildId,roomId}),
    async commsRoleSet(plan){
      const result=await read('matrix_room_role_set',{guildId:plan.guildId,roomId:plan.roomId,userId:plan.userId,level:plan.level,expectedLevels:plan.snapshot.levels,expectedActor:plan.snapshot.actor});
      if(result?.ok!==true || result.room_id!==plan.roomId || result.user_id!==plan.userId)throw Error('Role acknowledgement unavailable.');return result;
    },
    commsMembers: (guildId,roomId,banned=false) => read(banned?'matrix_banned_members':'matrix_members',{guildId,roomId}),
    async commsMembership(plan,current=()=>true){
      if(!['kick','ban','unban','invite'].includes(plan.action))throw Error('Unknown membership action.');
      const state=await this.commsStatus(plan.guildId),net=state?.networks?.find(n=>n.guild_id===plan.guildId);
      if(!net?.logged_in || net.user_id!==plan.actor)throw Error('Comms account changed. Refresh members.');
      if(!current())throw Error('Membership review closed.');
      const result=await read('matrix_membership',{guildId:plan.guildId,roomId:plan.roomId,userId:plan.userId,action:plan.action,reason:plan.reason || null,expectedActor:plan.actor});
      if(result?.ok!==true || result.room_id!==plan.roomId || result.user_id!==plan.userId || result.action!==plan.action)throw Error('Guild action acknowledgement unavailable.');return result;
    },
    commsPinned: (guildId,roomId) => read('matrix_pinned',{guildId,roomId}),
    async commsRoomThreads(network,roomId,participated,from){
      if(!network.user_id)throw Error('Select a connected Comms account to read threads.');
      const page=await read('matrix_room_threads',{guildId:network.guild_id,roomId,participated,from,expectedActor:network.user_id});
      if(page?.actor!==network.user_id||page.room_id!==roomId||page.participated!==participated||!Array.isArray(page.threads))
        throw Error('The thread list did not match this account and conversation.');
      return page;
    },
    async commsThread(guildId,roomId,eventId,from,expectedActor) {
      if(!expectedActor)throw Error('Select a connected Comms account to read this thread.');
      const page=await read('matrix_thread_page',{guildId,roomId,eventId,from:from||null,expectedActor});
      if(page?.actor!==expectedActor||page.room_id!==roomId||page.event_id!==eventId)
        throw Error('Thread history did not match this account and conversation. Reopen the thread.');
      return page;
    },
    commsObjectRoom:(guildId,objectId,expectedActor)=>read('matrix_object_room',{guildId,objectId,expectedActor}),
    async openObjectConversation({network,id,room},current){
      if(!/^(?:2|9)-\d{1,9}$/.test(id))throw Error('Unsupported object conversation.');
      const state=await this.commsStatus(network.guild_id),net=state?.networks?.find(n=>n.guild_id===network.guild_id);if(!network.user_id||!net?.logged_in||net.user_id!==network.user_id)throw Error('Comms account changed.');
      const fresh=await this.commsObjectRoom(network.guild_id,id,network.user_id);
      if(fresh?.connected!==true||fresh.guild_id!==network.guild_id||['alias','server_name','room_id'].some(k=>(fresh[k]??null)!==(room[k]??null)))throw Error('Object conversation changed. Check it again.');
      if(!current())throw Error('Conversation review closed.');
      if(fresh.room_id&&fresh.joined)return fresh;
      if(room.joined)throw Error('You are no longer joined. Review the conversation before joining again.');
      if(!fresh.alias)throw Error('Object conversation alias unavailable.');
      if(!fresh.room_id&&!fresh.can_create)throw Error('This object conversation is unavailable.');
      const result=await read('matrix_object_room_create',{guildId:network.guild_id,objectId:id,review:{actor:network.user_id,alias:fresh.alias,room_id:fresh.room_id||null}});
      if(result?.joined!==true||typeof result.room_id!=='string'||!result.room_id.startsWith('!')||fresh.room_id&&result.room_id!==fresh.room_id)throw Error('Conversation membership could not be confirmed.');return result;
    },
    commsStatus: key => {
      const player=typeof key==='string'&&/^0-\d{1,9}#(1-\d{1,9})$/.exec(key);
      return read('matrix_status',player?{asPlayer:player[1]}:{});
    },
    commsPresence: guildId => read('matrix_presence',{guildId}),
    commsRooms: guildId => read('matrix_rooms',{guildId}),
    async commsConnectionChange({network,operator,action}){
      if(!['connect','disconnect'].includes(action))throw Error('Unknown connection action.');
      const account=await this.accountContext();if(!operator||account?.player_id!==operator)throw Error('Game account changed.');
      const state=await this.commsStatus(network.guild_id),fresh=state?.networks?.find(n=>n.guild_id===network.guild_id);
      if(!fresh||fresh.homeserver!==network.homeserver||fresh.user_id!==network.user_id)throw Error('Comms identity or server changed.');
      if(action==='disconnect'&&!fresh.logged_in)throw Error('This Comms account is already disconnected.');
      if(action==='connect'&&fresh.logged_in)return {ok:true};if(action==='connect'&&fresh.state==='connecting')throw Error('Sign-in is already in progress.');
      const result=await read(action==='connect'?'matrix_connect':'matrix_disconnect',{guildId:network.guild_id});if(result?.ok!==true)throw Error('Connection change could not be confirmed.');return result;
    },
    async commsDirect({network,player},current=()=>true){
      if(!/^1-\d+$/.test(player))throw Error('Invalid player ID.');
      const state=await this.commsStatus(network.guild_id),fresh=state?.networks?.find(n=>n.guild_id===network.guild_id);
      if(!network.user_id||!fresh?.logged_in||fresh.user_id!==network.user_id)throw Error('Comms account changed.');
      if(!current())throw Error('Direct conversation review closed.');
      const result=await read('matrix_dm',{guildId:network.guild_id,playerId:player,expectedActor:network.user_id});
      /* Any room id: a current room version's is opaque ("!R2-1pTF…"), with no ":server" part to demand. */
      if(result?.player_id!==player||!/^![!-~]{1,254}$/.test(result?.room_id||''))throw Error('Direct conversation could not be confirmed.');return result;
    },
    commsServers:()=>read('matrix_servers'),
    commsBrowse:(guildId,query,server,since=null)=>read('matrix_browse',{guildId,query:query||null,server:server||null,since}),
    async commsRoomMembership({network,room,action,server}){
      if(!['join','decline'].includes(action)||!/^![^\s\x00-\x1f\x7f]+$/u.test(room?.room_id||''))throw Error('Invalid conversation action.');
      const state=await this.commsStatus(network.guild_id),session=state?.networks?.find(n=>n.guild_id===network.guild_id);
      if(!network.user_id||!session?.logged_in||session.user_id!==network.user_id)throw Error('Comms account changed.');
      if(action==='decline'){const fresh=await this.commsRooms(network.guild_id),invitation=fresh.rooms?.find(r=>r.room_id===room.room_id);if(!invitation?.invited||invitation.joined)throw Error('This is no longer a pending invitation.');}
      const args={guildId:network.guild_id,roomId:room.room_id,expectedActor:network.user_id};
      const alias=room.canonical_alias||'',split=alias.indexOf(':');
      const via=server||(alias.startsWith('#')&&split>1?alias.slice(split+1):null);
      if(action==='join'&&via)args.via=via;
      const result=await read(action==='join'?'matrix_join':'matrix_leave',args);if(result?.ok!==true)throw Error('Guild action acknowledgement unavailable.');return result;
    },
    async commsRoomPin({network,roomId,action,pinned}){
      if(!['pin','up','down'].includes(action)||action==='pin'&&typeof pinned!=='boolean')throw Error('Invalid room pin action.');
      const state=await this.commsStatus(network.guild_id),net=state?.networks?.find(n=>n.guild_id===network.guild_id);if(!network.user_id||!net?.logged_in||net.user_id!==network.user_id)throw Error('Comms account changed.');
      const before=await this.commsRooms(network.guild_id),room=before?.rooms?.find(r=>r.room_id===roomId);if(!room?.joined||action!=='pin'&&!Number.isInteger(room.home_rank))throw Error('Room membership or pin changed. Refresh the conversation.');
      const result=await read(action==='pin'?'matrix_room_pin':'matrix_room_pin_move',{guildId:network.guild_id,roomId,...(action==='pin'?{pinned}:{up:action==='up'})});
      if(result?.ok!==true||result.room_id!==roomId||action==='pin'&&result.pinned!==pinned)throw Error('Room pin change was not confirmed.');
      const updated=await this.commsRooms(network.guild_id);if(!Array.isArray(updated?.rooms))throw Error('Pin request acknowledged; refresh Comms to read the new order.');return {...result,rooms:updated.rooms};
    },
    async commsMute({network,roomId,before,muted}){
      if(typeof before!=='boolean'||typeof muted!=='boolean')throw Error('Refresh the conversation to read notification settings.');
      const state=await this.commsStatus(network.guild_id),net=state?.networks?.find(n=>n.guild_id===network.guild_id);if(!network.user_id||!net?.logged_in||net.user_id!==network.user_id)throw Error('Comms account changed.');
      const rooms=await this.commsRooms(network.guild_id),room=rooms.rooms?.find(r=>r.room_id===roomId);if(!room?.joined||room.muted!==before)throw Error('Room membership or notification settings changed. Refresh the conversation.');
      const result=await read('matrix_mute',{guildId:network.guild_id,roomId,muted});if(result?.ok!==true||result.muted!==muted)throw Error('Notification change could not be confirmed.');return result;
    },
    async commsMarkRead({network,roomId,eventId}){
      if(typeof eventId!=='string'||!eventId.startsWith('$'))throw Error('No server message is available to mark read.');
      const state=await this.commsStatus(network.guild_id),net=state?.networks?.find(n=>n.guild_id===network.guild_id);if(!network.user_id||!net?.logged_in||net.user_id!==network.user_id)throw Error('Comms account changed.');
      const result=await read('matrix_mark_read',{guildId:network.guild_id,roomId,eventId,expectedActor:network.user_id});if(result?.ok!==true)throw Error('Read marker request was not accepted.');return result;
    },
    commsOpenUrl:url=>read('matrix_open_url',{url}),
    commsMedia:(guildId,mxc,size=320)=>read('matrix_media',{guildId,mxc,size:size===800?800:320}),
    commsHistory:(guildId,roomId,expectedActor,beforeEvent,cursor)=>read('matrix_backfill',{guildId,roomId,expectedActor,beforeEvent,cursor,limit:40}),
    commsTimeline: (guildId,roomId) => read('matrix_timeline',{guildId,roomId,limit:60}),
    energyMarket: () => read('terminal_market'),
    async sellEnergy(plan,current){
      try{
        if(!Number.isSafeInteger(plan.powerMw)||plan.powerMw<1e6||!Number.isSafeInteger(plan.rate)||plan.rate<1||!Number.isSafeInteger(plan.maxDays)||plan.maxDays<1)throw Error('Invalid selling terms.');
        const fresh=await this.energy();if(!plan.player||fresh?.player_id!==plan.player)throw Error('Account changed.');
        if((fresh.selling?.provider_id||null)!==plan.provider||(fresh.selling?.substation_id||null)!==plan.substation||(fresh.selling?.offered_mw??null)!==plan.offered)throw Error('Selling setup changed. Review again.');
        if(!current())throw Error('Selling review closed.');
      }catch(error){error.beforeSubmission=true;throw error;}
      const result=await read('mcp_energy_sell',{powerMw:plan.powerMw,rate:plan.rate,maxDays:plan.maxDays,...(plan.access?{access:plan.access}:{})});
      if(result?.ok!==true)throw Error('Native selling acknowledgement unavailable.');return result;
    },
    contributionEstimate:(substationId,changeMw,targetShareMw)=>read('terminal_contribution_estimate',{substationId,changeMw,targetShareMw}),
    energySubstations:()=>read('terminal_substations'),
    previewSubstation:plan=>read('terminal_substation_preview',{substationId:plan.station,action:'connection_max',args:{value:plan.value}}),
    async changeSubstation(plan,current){
      const reviewed=plan.preview;
      const key=/^[0-9a-f]{64}$/.test(reviewed?.review_key||'')?reviewed.review_key:null;
      try{
        const account=await this.accountContext();
        if(account?.player_id!==plan.player)throw Error('Account changed.');
        if(reviewed?.ok!==true||reviewed.substation_id!==plan.station||reviewed.signed_as?.player_id!==plan.player||
          reviewed.action!=='connection_max'||reviewed.payload?.substationId!==plan.station||reviewed.payload?.connectionCapacityMaximum!==plan.value)
          throw Error('Preview does not match this cap change.');
        if(!key){
          const fresh=await this.previewSubstation(plan);
          if(fresh?.ok!==true||fresh.substation_id!==plan.station||['action','payload','warnings','share_mw','share_after_mw','connection_count','connection_max_mw','knocked_offline','offline_checked','power_impact','signed_as'].some(k=>JSON.stringify(fresh[k])!==JSON.stringify(reviewed[k])))throw Error('Substation impact changed. Review again.');
        }
        if(!current())throw Error('Substation review closed.');
      }catch(error){throw Object.assign(Error(error.message||String(error)),{beforeSubmission:true});}
      const args={value:plan.value};if(key)args.review_key=key;
      const result=await read('terminal_substation_action',{substationId:plan.station,action:'connection_max',args});
      if(result?.ok!==true)throw Error('Native acknowledgement unavailable.');return result;
    },
    energyProviders:()=>read('terminal_providers'),
    previewProvider:plan=>read('terminal_provider_preview',{providerId:plan.provider,action:plan.action,args:plan.args}),
    async changeProvider(plan,current){
      const account=await this.accountContext();if(!plan.player||account?.player_id!==plan.player)throw Error('Account changed.');
      const fresh=await this.previewProvider(plan);
      if(fresh?.ok!==true||fresh.provider_id!==plan.provider||fresh.action!==plan.action||fresh.signed_as?.player_id!==plan.player||['payload','warnings','open_agreements','signed_as'].some(k=>JSON.stringify(fresh[k])!==JSON.stringify(plan.preview[k])))throw Error('Provider preview changed. Review again.');
      if(!current())throw Error('Provider review closed.');
      const result=await read('terminal_provider_action',{providerId:plan.provider,action:plan.action,args:plan.args});
      if(result?.ok!==true)throw Error('Native acknowledgement unavailable.');return result;
    },
    agreementTerms:id=>read('terminal_agreement_terms',{agreementId:id}),
    async extendAgreement(reviewed,endBlock,current){
      try{
        const account=await this.accountContext();
        if(account?.player_id!==reviewed.owner||!current())throw Error('Account or agreement view changed.');
      }catch(error){throw Object.assign(Error(String(error.message||error)),{beforeSigning:true});}
      const result=await read('terminal_extend_agreement',{reviewed,endBlock});
      if(result?.state==='refused')throw Object.assign(Error(result.reason),{refused:true});
      return result;
    },
    /* Close a rented agreement, or change the power it carries (value = the new capacity in mW), on reviewed terms. */
    async changeAgreement(reviewed,action,value,current){
      try{
        const account=await this.accountContext();
        if(account?.player_id!==reviewed.owner||!current())throw Error('Account or agreement view changed.');
        if(!['close','capacity'].includes(action)||(action==='capacity'&&!/^[1-9]\d{0,18}$/.test(String(value))))throw Error('Invalid agreement change.');
      }catch(error){throw Object.assign(Error(String(error.message||error)),{beforeSigning:true});}
      const result=await read('terminal_change_agreement',{reviewed,action,...(action==='capacity'?{value:String(value)}:{})});
      if(result?.state==='refused')throw Object.assign(Error(result.reason),{refused:true});
      return result;
    },
    /* How many structs the held players own (the armada's struct list, one row asked for). */
    armadaStructCount:()=>read('mcp_armada_structs',{page:1,page_size:1}),
    /* Every allocation the player controls, and every substation on the chain (capacity, load, connections, cap). */
    allocations:()=>read('mcp_allocations'),
    /* One page (100 rows, newest first) of a held player's durable record of coins in and out. */
    inventoryHistory:(player,page)=>read('mcp_inventory_history',{...(player?{player}:{}),page:page||1}),
    rentalHistory:player=>read('terminal_rental_history',{player}),
    energyAgreements: (player,refresh=false) => read('terminal_agreements',{player,refresh}),
    async connectEnergyAllocation(plan,current){
      const [energy,data]=await Promise.all([this.energy(),this.objectRecords([plan.allocation])]);
      const entry=data?.records?.find(row=>row.id===plan.allocation);
      const allocation=entry?.record?.Allocation||entry?.record?.allocation;
      if(!/^1-\d{1,9}$/.test(plan.player)||energy?.player_id!==plan.player||
         !/^4-\d{1,9}$/.test(plan.station)||energy.substation?.id!==plan.station)throw Error('Account or substation changed. Refresh the allocation.');
      if(entry?.error||allocation?.id!==plan.allocation||allocation.controller!==plan.player||allocation.destinationId)throw Error('Allocation changed. Refresh its record.');
      if(!current())throw Error('Allocation review closed.');
      const result=await read('mcp_allocation_connect',{allocationId:plan.allocation,destinationId:plan.station});
      if(result?.ok!==true)throw Error('Connection acknowledgement unavailable.');
    },
    async rentEnergy(plan,current=()=>true){
      try{
        const energy=await this.energy();
        if(energy?.player_id!==plan.player || (energy.substation?.id!==plan.substation && !(plan.landing&&plan.landing===plan.substation&&/^4-\d{1,9}$/.test(plan.landing))))throw Error('Account or destination changed. Reopen the rental review.');
        const market=await this.energyMarket(),offer=market?.providers?.find(p=>p.id===plan.provider);
        if(!offer || offer.policy!=='openMarket' || ['rate_amount','rate_denom','rate_capacity','capacity_min','capacity_max','duration_min','duration_max'].some(k=>offer.provider?.[k]!==plan.terms[k]))throw Error('Published terms changed. Review the current offer.');
        if(!current())throw Error('Rental review closed.');
      }catch(error){
        const refusal=new Error(String(error.message||error));refusal.beforeSubmission=true;throw refusal;
      }
      return read('mcp_energy_rent',{providerId:plan.provider,capacity:plan.capacity,duration:plan.duration,...(plan.landing?{substationId:plan.landing}:{})});
    },
    playerSearch: query => read('mcp_player_search',{query}),
    async saveTargetRule({kind,id,expected,next},current){
      const weight=v=>typeof v==='number'&&Number.isFinite(v)&&v>=0&&v<=10;
      const player=kind==='player',removing=next===null;
      if(player){
        if(!/^1-\d{1,9}$/.test(id)||expected!==removing||(!removing&&next!==true))throw Error('Invalid player protection change.');
      }else if(kind!=='priority'||!/^0-\d{1,9}$/.test(id)||(expected!==null&&!weight(expected))||(!removing&&!weight(next))||next===expected){
        throw Error('Invalid guild priority change.');
      }
      const payload={kind:player?'protected':'priority_guild',id,action:removing?'remove':'add',expected};
      if(!player&&!removing)payload.weight=next;
      if(!current())throw Error('Target list review closed.');
      const result=await read('mcp_config_set',{domain:'combat_lists',payload});
      const saved=window.ConsoleTargetLists(result),row=saved[kind].find(r=>r.id===id);
      if(!result.ok||(removing?!!row:player?!row:row?.weight!==next))throw Error('Change unconfirmed. Refresh target lists.');
      return saved;
    },
    async changeRival(rival,action,current){
      if(!/^1-\d{1,9}$/.test(rival?.player_id)||!['mute','unmute','remove'].includes(action))throw Error('Invalid rivalry change.');
      const before=window.ConsoleRivalRows(await this.combatRelationships()).find(r=>r.player_id===rival.player_id);
      if(!before||before.muted!==rival.muted||before.expired!==rival.expired||
         (action==='remove'&&['last_seen_ms','attacks','weight','note','label','ore_lost','damage_taken','structs_lost'].some(k=>before[k]!==rival[k])))throw Error('The rivalry changed. Refresh rivals before trying again.');
      if(!current())throw Error('The selected rival changed.');
      const result=await read('mcp_config_set',{domain:'combat_lists',payload:{kind:'grudge',id:rival.player_id,action}});
      const rows=window.ConsoleRivalRows(result),after=rows.find(r=>r.player_id===rival.player_id);
      if(result?.ok!==true||(action==='remove'?!!after:after?.muted!==(action==='mute')))throw Error('Change unconfirmed. Refresh rivals to check its current state.');
      return rows;
    },
    combatRelationships: () => read('mcp_war_bundle'),
    previewRaidReturn:fleet=>read('mcp_ticket_preview',{act:'raid_call_off',args:{fleet}}),
    async returnRaidFleet(plan,current){
      try{if(!/^9-\d{1,9}$/.test(plan.fleet)||!/^2-\d{1,9}$/.test(plan.planet))throw Error('Invalid raid selection.');
        const account=await this.accountContext();if(!plan.operator||account?.player_id!==plan.operator)throw Error('Account changed. Reopen raid return.');
        const fresh=await this.previewRaidReturn(plan.fleet);
        if(fresh?.act!=='raid_call_off'||fresh.refusal||fresh.fleet!==plan.fleet||fresh.planet!==plan.planet)throw Error(fresh?.refusal?.words||'Active raid changed. Refresh Spectator.');
        if(['effect','signs','signatures'].some(k=>JSON.stringify(fresh[k])!==JSON.stringify(plan.preview[k])))throw Error('Return plan changed. Review again.');
        if(!current())throw Error('Raid return review closed.');
      }catch(error){error.beforeSubmission=true;throw error;}
      return read('mcp_ticket_sign',{act:'raid_call_off',args:{fleet:plan.fleet}});
    },
    validateRaidPairs(pairs){
      if(!Array.isArray(pairs)||!pairs.length||pairs.some(p=>!/^2-\d{1,9}$/.test(p.planet)||!/^1-\d{1,9}$/.test(p.raider)))throw Error('Assign one owned player ID to every planet.');
      if(new Set(pairs.map(p=>p.planet)).size!==pairs.length||new Set(pairs.map(p=>p.raider)).size!==pairs.length)throw Error('Use each planet and lead player only once.');
    },
    previewBulkRaid(pairs){this.validateRaidPairs(pairs);return read('mcp_ticket_preview',{act:'raid_bulk',args:{planets:pairs.map(p=>p.planet),raiders:pairs.map(p=>p.raider)}});},
    async submitBulkRaid(plan,current){
      try{this.validateRaidPairs(plan.pairs);const roster=await this.raidRoster();if(!plan.operator||roster?.rows?.find(r=>r.role==='primary')?.player_id!==plan.operator)throw Error('Account changed. Reopen batch review.');
        if(plan.pairs.some(p=>!roster.rows.some(r=>r.player_id===p.raider)))throw Error('A lead player is no longer in your roster.');
        const fresh=await this.previewBulkRaid(plan.pairs);if(fresh?.act!=='raid_bulk'||fresh.refusal)throw Error(fresh?.refusal?.words||'Batch preview unavailable.');
        if(!Array.isArray(fresh.pairs)||fresh.pairs.length!==plan.pairs.length||fresh.pairs.some((p,i)=>p.planet!==plan.pairs[i].planet||p.raider!==plan.pairs[i].raider))throw Error('Batch preview changed targets.');
        if(['pairs','effect','signs','signatures'].some(k=>JSON.stringify(fresh[k])!==JSON.stringify(plan.preview[k])))throw Error('Batch conditions changed. Review again.');if(!current())throw Error('Batch review closed.');
      }catch(error){error.beforeSubmission=true;throw error;}
      return read('mcp_ticket_sign',{act:'raid_bulk',args:{planets:plan.pairs.map(p=>p.planet),raiders:plan.pairs.map(p=>p.raider)}});
    },
    raidRoster:()=>read('mcp_roster',{refreshIfOlderMs:0}),
    previewRaid:(planet,raider)=>read('mcp_ticket_preview',{act:'raid',args:{planet,raider}}),
    async submitRaid(plan,current){
      try{
        if(!/^2-\d{1,9}$/.test(plan.planet)||!/^1-\d{1,9}$/.test(plan.raider))throw Error('Invalid raid selection.');
        const roster=await this.raidRoster();if(!plan.operator||roster?.rows?.find(r=>r.role==='primary')?.player_id!==plan.operator)throw Error('Account changed. Reopen raid review.');if(!Array.isArray(roster?.rows)||!roster.rows.some(r=>r.player_id===plan.raider))throw Error('Selected player is no longer in your roster.');
        const fresh=await this.previewRaid(plan.planet,plan.raider);
        if(fresh?.act!=='raid'||fresh.planet!==plan.planet||fresh.raider!==plan.raider||fresh.refusal)throw Error(fresh?.refusal?.words||'Raid preview unavailable.');
        if(['fleet','effect','signs','signatures','window','gaps'].some(k=>JSON.stringify(fresh[k])!==JSON.stringify(plan.preview[k])))throw Error('Raid conditions changed. Review again.');
        if(!current())throw Error('Raid review closed.');
      }catch(error){error.beforeSubmission=true;throw error;}
      return read('mcp_ticket_sign',{act:'raid',args:{planet:plan.planet,raider:plan.raider}});
    },
    guildTargets:(guild,page=0,sort='ore')=>{if(!/^0-\d{1,9}$/.test(guild))throw Error('Invalid guild.');return read('mcp_war_targets',{filter:{guild},page,page_size:25,sort});},
    guildDiplomacy:(guild,window='14d')=>read('mcp_diplomacy',{guild,window}),
    guildStanding(data,guild){
      const lists=data?.lists;if(!lists||!['yours','allied','rival_guilds'].every(k=>Array.isArray(lists[k])))throw Error('Guild combat lists unavailable.');
      if(lists.yours.includes(guild))return 'yours';
      if(lists.rival_guilds.some(r=>r.guild_id===guild))return 'rival';
      const ally=lists.allied.find(r=>r.guild_id===guild);return ally?(ally.kind==='partner'?'partner':'ally'):'none';
    },
    async changeGuildStanding(plan,current){
      if(!/^0-\d{1,9}$/.test(plan.guild)||!['none','rival','ally','partner'].includes(plan.next))throw Error('Invalid guild standing.');
      const fresh=await this.guildDiplomacy(plan.guild);
      const before=this.guildStanding(fresh,plan.guild);if(before==='yours')throw Error('This is one of your guilds.');
      if(before!==plan.before)throw Error('Standing changed. Refresh diplomacy.');
      if(!current())throw Error('Diplomacy review closed.');
      const result=await read('mcp_config_set',{domain:'combat_lists',payload:{action:'set',kind:'guild',id:plan.guild,standing:plan.next,label:plan.name||plan.guild}});
      if(result?.ok!==true||this.guildStanding({lists:{...result.lists,yours:fresh.lists.yours}},plan.guild)!==plan.next)throw Error('Standing could not be confirmed. Refresh diplomacy.');return result;
    },
    playerHistory: id => read('terminal_tearsheet',{id}),
    playerAchievements: player => read('terminal_achievements',{player}),
    playerProfile: player => read('mcp_player_profile',{player}),
    playerDetail: player => read('mcp_player_detail',{player}),
    soundConfig: () => read('sound_config_get'),
    revealSoundConfig: () => read('sound_reveal_config'),
    soundTraceSet: enabled => read('sound_trace_set',{enabled}),
    async watchSoundTrace(handler){
      if(!window.__TAURI__?.event?.listen)throw Error('Desktop event connection unavailable.');
      return window.__TAURI__.event.listen('sound-trace',event=>handler(event.payload));
    },
    soundMix: patch => read('sound_config_set',{patch}),
    soundCue: (id,patch) => read('sound_mount_set',{id,patch}),
    async soundPick(id,replace){
      const result=await read('sound_pick_file',{id,replace:replace??null});
      if(result?.cancelled===true)return result;
      if(result?.ok!==true||result.id!==id)throw Error('File assignment could not be confirmed. Refresh the cue before retrying.');
      return result;
    },
    soundPack: action => {if(!['import','export'].includes(action))throw Error('Unknown sound pack action.');return read('sound_'+action);},
    savedCharts:()=>read('terminal_charts'),
    async changeSavedChart({action,name,before,params},current){
      if(!['save','delete'].includes(action))throw Error('Unknown chart action.');
      const records=await this.savedCharts();if(!Array.isArray(records))throw Error('Saved charts unavailable.');const fresh=records.find(r=>r.name===name)||null;
      if(JSON.stringify(fresh)!==JSON.stringify(before))throw Error('Saved chart changed. Refresh the list.');if(action==='delete'&&!fresh)throw Error('Chart no longer exists.');if(!current())throw Error('Chart view closed.');
      const result=await read(action==='save'?'terminal_chart_save':'terminal_chart_delete',action==='save'?{name,params,word:before?.word||null}:{name});
      if(result?.ok!==true||!Array.isArray(result.charts)||action==='save'&&result.name!==name)throw Error('Chart acknowledgement unavailable.');return result;
    },
    chartCatalog:()=>read('terminal_chart_catalog'),
    async chartContext(){const roster=await read('mcp_roster',{refreshIfOlderMs:0});if(!Array.isArray(roster?.rows))throw Error('Player context unavailable.');return roster.rows.find(r=>r.role==='primary')||null;},
    chartSeries:(series,windowS,points)=>read('terminal_chart_series',{series,windowS,points:points||160}),
    networkHealthHistory: (period='24h') => read('viz_health',{window:period}),
    intervalAttempts: (start,end,includeEnd,issues,before) => read('terminal_interval_attempts',{start_ms:start,end_ms:end,include_end:includeEnd,issues_only:issues,before_id:before}),
    attemptFollowups: (id,at,after) => read('terminal_attempt_followups',{record_id:id,recorded_ms:at,after_id:after}),
    transactionReceipt: hash => read('terminal_tx_receipt',{tx_hash:hash}),
    networkHealth: () => read('mcp_health'),
    operations: () => read('mcp_work'),
    proofTasks: () => read('mcp_work',{proofTasksOnly:true}),
    stopProof: (pid,run) => {
      if(!pid||typeof run!=='string'||!run)throw Error('Refresh the proof before stopping it.');
      return read('stop_hash_task',{pid,expectedRun:run});
    },
    transactionSnapshot: () => read('mcp_tx_snapshot'),
    transactionHistory: (limit,playerId,orderId,issuesOnly=false) => read('mcp_tx_snapshot',{
      historyOnly:true,limit,...(playerId?{playerId}:{}),...(orderId?{orderId,issuesOnly}:{})
    }),
    growthTelemetry: (filters,fresh=false) => read('terminal_onboarding',{filters:{...filters,retention_players:true,activation_players:true,step_players:true},fresh}),
    guildCommand: (guild,rallyEvent) => read('mcp_guild_command',rallyEvent?{guild,rallyEvent}:{guild}),
    async guildPermissionsUpdate(plan){
      const keys=['rally','direct','publish'];
      try{
        if(keys.some(k=>!Number.isInteger(plan.next?.[k])||plan.next[k]<1||plan.next[k]>101))throw Error('Each threshold must be a rank from 1 to 101.');
        const account=await this.accountContext();if(account?.player_id!==plan.operator||account?.guild_id!==plan.guildId)throw Error('Account or guild changed.');
        const fresh=await this.guildCommand(plan.guildId);if(fresh?.guild!==plan.guildId||fresh.me?.player!==plan.operator||fresh.owner!==plan.operator||!fresh.me?.rights?.set_ladder)throw Error('Only the current guild owner can change coordination permissions.');
        if(JSON.stringify(fresh.ladder)!==JSON.stringify(plan.before))throw Error('Coordination permissions changed. Review the current thresholds.');
      }catch(error){const refusal=new Error(String(error.message||error));refusal.beforeSubmission=true;throw refusal;}
      const result=await read('mcp_guild_ladder_set',Object.fromEntries(keys.map(k=>[k,plan.next[k]])));
      if(result?.ok!==true||!result.event_id||keys.some(k=>result.ladder?.[k]!==plan.next[k]))throw Error('Permission publication could not be confirmed.');return result;
    },
    async guildPriorityUpdate(plan){
      let args;
      try{
        const account=await this.accountContext();if(account?.player_id!==plan.operator||account?.guild_id!==plan.guildId)throw Error('Account or guild changed.');
        const fresh=await this.guildCommand(plan.guildId);if(fresh?.guild!==plan.guildId||fresh.me?.player!==plan.operator||!fresh.me?.rights?.direct)throw Error('Priority permission is unavailable.');
        if(JSON.stringify(fresh.priority||null)!==JSON.stringify(plan.before))throw Error('Guild priorities changed. Review the current order.');
        if(plan.action==='remove'){const items=fresh.priority?.items;if(!Number.isInteger(plan.index)||!items||JSON.stringify(items[plan.index])!==JSON.stringify(plan.item))throw Error('Priority no longer matches.');args={item:{items:items.filter((_,i)=>i!==plan.index)},undo:true};}
        else if(plan.action==='reorder'){
          const items=fresh.priority?.items,positions=plan.positions;
          if(!Array.isArray(items)||!Array.isArray(positions)||positions.length!==items.length||
            new Set(positions).size!==items.length||positions.some(i=>!Number.isInteger(i)||i<0||i>=items.length)||
            positions.every((i,rank)=>i===rank))throw Error('Choose a new order for the current priorities.');
          args={item:{positions:[...positions]}};
        }
        else if(plan.action==='promote'){
          if(!['mine','refine'].includes(plan.item?.task)||!/^1-\d+$/.test(plan.item?.player)||!(plan.until===null||Number.isFinite(plan.until)&&plan.until>Date.now()))throw Error('Invalid work priority or elapsed expiry.');
          const members=await this.guildMembers(plan.guildId);if(members?.guild_id!==plan.guildId||!members.members?.some(m=>m.player_id===plan.item.player))throw Error('Player is no longer in this guild.');
          args={item:{task:plan.item.task,player:plan.item.player},untilMs:plan.until};
        }else throw Error('Unknown priority action.');
        args.item.review={expected:fresh.priority?.items||[],guild:plan.guildId,operator:plan.operator};
      }catch(error){const refusal=new Error(String(error.message||error));refusal.beforeSubmission=true;throw refusal;}
      const result=await read('mcp_guild_priority_set',args);
      if(result?.before_submission===true){const refusal=Error(result.error||'Guild priorities changed.');refusal.beforeSubmission=true;throw refusal;}
      if(result?.ok!==true||!result.event_id||!Array.isArray(result.items))throw Error('Priority acknowledgement unavailable.');
      if(plan.action==='reorder'){
        const reviewed=args.item.positions.map(i=>args.item.review.expected[i]);
        if(JSON.stringify(result.items)!==JSON.stringify(reviewed))throw Error('Published order differs from the reviewed order.');
      }
      if(plan.action==='remove'&&JSON.stringify(result.items)!==JSON.stringify(args.item.items))throw Error('Published order differs from the reviewed removal.');if(plan.action==='promote'&&(result.items[0]?.player!==plan.item.player||result.items[0]?.task!==plan.item.task))throw Error('Published priority differs from the reviewed work.');return result;
    },
    async guildPlanPublish(plan,current=()=>true){
      let expected;
      try{
        const account=await this.accountContext();if(account?.player_id!==plan.operator||account?.guild_id!==plan.guildId)throw Error('Account or guild changed.');
        const fresh=await this.guildCommand(plan.guildId);
        if(fresh?.guild!==plan.guildId||fresh.me?.player!==plan.operator||!fresh.me?.rights?.publish)throw Error('Publishing permission is unavailable.');
        if(!/^![!-~]{1,254}$/.test(plan.original.rally_room_id)||!plan.original.rally_user_id||
           fresh.rally_room_id!==plan.original.rally_room_id||fresh.rally_user_id!==plan.original.rally_user_id)
          throw Error('The guild conversation or posting identity changed. Reopen publication.');
        const versions=data=>(data.plans||[]).map(p=>[p.version,p.event_id]);
        if(JSON.stringify(versions(fresh))!==JSON.stringify(versions(plan.original)))throw Error('Another plan was published. Review the latest version first.');
        if(!Array.isArray(plan.lines)||!plan.lines.length||plan.lines.length>16||new Set(plan.lines.map(l=>JSON.stringify(l))).size!==plan.lines.length)throw Error('Choose 1–16 distinct settings.');
        if(plan.lines.some(line=>!fresh.draft?.some(item=>JSON.stringify(item.line)===JSON.stringify(line))))throw Error('Your strategy changed. Rebuild the publication review.');
        const previous=fresh.plans.reduce((latest,item)=>!latest||latest.version<item.version?item:latest,null);
        expected={guild:plan.guildId,player:plan.operator,room_id:fresh.rally_room_id,user_id:fresh.rally_user_id,
          previous_version:previous?.version??0,previous_event:previous?.event_id??null};
        if(!current())throw Error('Publication review closed.');
      }catch(error){const refusal=new Error(String(error.message||error));refusal.beforeSubmission=true;throw refusal;}
      const result=await read('mcp_war_plan_publish',{lines:plan.lines,expected});
      if(result?.before_submission){const error=new Error(result.error||'Review publication again.');error.beforeSubmission=true;throw error;}
      if(result?.room_id!==expected.room_id||result?.guild!==expected.guild||result?.user_id!==expected.user_id||
         result?.version!==expected.previous_version+1)throw Error('Publication destination or version could not be confirmed.');
      if(result?.ok!==true||!Number.isInteger(result.version)||!/^\$[!-~]{1,254}$/.test(result.event_id))throw Error('Publication acknowledgement unavailable.');return result;
    },
    needsYou:()=>read('mcp_needs_you'),
    guildPlanPreview: version => read('mcp_war_plan_preview',{version}),
    async reviewedGuildPlan(plan,current,adopting){
      try{
        const command=await this.guildCommand(plan.guildId);
        if(command?.guild!==plan.guildId||command.me?.player!==plan.operator)throw Error('Guild or account changed. Reopen the plan.');
        const fresh=await this.guildPlanPreview(plan.version),expected=plan.preview.review;
        if(fresh.plan?.event_id!==plan.preview.plan.event_id||fresh.plan?.version!==plan.version||
            JSON.stringify(fresh.review)!==JSON.stringify(expected)||
            (expected&&(expected.player!==plan.operator||expected.guild!==plan.guildId||expected.event_id!==fresh.plan.event_id))){
          throw Error('The plan or the responding account changed. Review again.');
        }
        if(adopting){
          if(JSON.stringify(fresh.plan)!==JSON.stringify(plan.preview.plan)||JSON.stringify(fresh.adopt)!==JSON.stringify(plan.preview.adopt))throw Error('Plan or current settings changed. Review again.');
          if(!plan.lines?.length||plan.lines.some(i=>!fresh.adopt.lines.some(l=>l.index===i&&l.applies?.state==='change')))throw Error('No valid changes selected.');
        }
        if(!current())throw Error('The plan review was closed.');
        return expected;
      }catch(error){
        const refusal=new Error(String(error.message||error));refusal.beforeSubmission=true;throw refusal;
      }
    },
    async guildPlanAdopt(plan,current=()=>true){
      const expected=await this.reviewedGuildPlan(plan,current,true);
      if(!current())throw Error('The plan review was closed.');
      const result=await read('mcp_war_plan_adopt',{version:plan.version,lines:plan.lines,expected});
      if(result?.ok!==true||!Number.isInteger(result.changed))throw Error('Adoption acknowledgement unavailable.');return result;
    },
    async guildPlanDecline(plan,current=()=>true){
      const expected=await this.reviewedGuildPlan(plan,current,false);
      if(!current())throw Error('The plan review was closed.');
      const result=await read('mcp_war_plan_decline',{version:plan.version,expected});
      if(result?.ok!==true||result.version!==plan.version||result.declined!==true||
          (expected&&result.event_id!==expected.event_id))throw Error('Decline acknowledgement unavailable.');
      return result;
    },
    async updateRally(plan,current=()=>true){
      try{const data=await this.guildCommand(plan.guildId);if(data?.guild!==plan.guildId||data.me?.player!==plan.operator)throw Error('Account or guild changed. Reopen the rally.');const rally=data.rallies?.find(row=>row.event_id===plan.eventId&&(!plan.roomId||row.room_id===plan.roomId));
      if(!rally||rally.closed||JSON.stringify(rally.rally)!==JSON.stringify(plan.frame))throw Error('Rally changed or closed. Refresh coordination.');
      if(plan.action==='answer'){if(![':contributing:',':cant:'].includes(plan.answer)||typeof plan.on!=='boolean')throw Error('Unsupported response.');const recorded=Array.isArray(rally.my_answers)?rally.my_answers.includes(plan.answer):rally.mine===plan.answer;if(recorded===plan.on)throw Error('Your response changed. Reopen the rally.');}
      else if(plan.action==='claim'){if(plan.release){if(rally.claim?.player!==plan.operator)throw Error('This claim is no longer yours.');}else if(!rally.rally?.asks?.includes('raid')||!rally.rally.home||(rally.claim&&rally.claim.player!==plan.operator))throw Error('Target is unavailable or claimed by another member.');}
      else throw Error('Unsupported rally action.');
      if(!current())throw Error('Rally review closed.');
      }catch(error){const refusal=new Error(String(error.message||error));refusal.beforeSubmission=true;throw refusal;}
      return plan.action==='answer'?read('mcp_rally_answer',{eventId:plan.eventId,answer:plan.answer,on:plan.on}):read('mcp_rally_claim',{eventId:plan.eventId,release:!!plan.release});
    },
    async postRally(plan,current=()=>true){
      try{const command=await this.guildCommand(plan.guildId);if(command?.guild!==plan.guildId||command.me?.player!==plan.operator||command.me?.rights?.rally!==true)throw Error('Account or rally permission changed. Reopen Guild.');
      const roster=await this.guildMembers(plan.guildId),member=roster?.members?.find(row=>row.player_id===plan.member);
      if(roster?.guild_id!==plan.guildId||!member?.under_attack||member.planet_id!==plan.planet||['by','fleet','home'].some(key=>(member.under_attack[key]??null)!==(plan.observedRaid?.[key]??null)))throw Error('Raid observation changed. Review the member again.');
      if(openRaidRally(command.rallies,plan.member,plan.planet,member.under_attack))throw Error('An open rally already covers this raid.');
      if(!current())throw Error('Rally review closed.');
      }catch(error){const refusal=new Error(String(error.message||error));refusal.beforeSubmission=true;throw refusal;}
      return read('matrix_rally_post',{guild_id:plan.guildId,planet:plan.planet,member:plan.member,attacker:plan.attacker||null,fleet:plan.fleet||null,home:plan.home||null,asks:plan.asks,direct:plan.direct,words:plan.note});
    },
    rallyTally: (eventId, scope) => read('mcp_rally_tally',{eventId,...scope}),
    guildOverview: (guildId=null,signer=null) => {if(guildId!==null&&!/^0-\d{1,9}$/.test(guildId))return Promise.reject(Error('An exact guild ID is required.'));return read('terminal_guild_admin_overview',{...(guildId?{guildId}:{}),...(signer?{signer}:{})});},
    guildMembers: guildId => read('terminal_guild_members',{guildId}),
    guildRankQuote: (guildId,targetRank) => read('terminal_rank_quote',{guildId,targetRank}),
    async guildRankPurchase(plan,current=()=>true){
      const roster=await read('mcp_roster',{refreshIfOlderMs:0});
      if(!plan.operator||roster?.rows?.find(r=>r.role==='primary')?.player_id!==plan.operator)throw Error('Account changed. Reopen Guild.');
      const fresh=await this.guildRankQuote(plan.guildId,plan.quote.target_rank);
      if(fresh?.ok!==true||['guild_id','target_rank','member','current_guild_id','current_rank','price','denom','kind'].some(k=>JSON.stringify(fresh[k])!==JSON.stringify(plan.quote[k])))throw Error('Rank quote changed. Review it again.');
      if(!current())throw Error('Rank review closed.');
      const result=await read('terminal_rank_purchase',{guildId:plan.guildId,targetRank:plan.quote.target_rank,maxPrice:plan.quote.price});
      if(result?.ok!==true)throw Error('Purchase acknowledgement unavailable.');return result;
    },
    guildRecord: id => read('terminal_tearsheet',{id}),
    /* Invitations with a rank and rights, and a guild's owner (guild_invite.rs). The app re-reads the chain for every one
       of these; `reviewed` is the preview's own list of what is signed, and the app refuses when anything in it has moved. */
    inviteLookup: (guild,query) => read('mcp_invite_lookup',{guild,query}),
    invites: (guild=null) => read('mcp_invites',{guild}),
    inviteSend: ({guild,to,rank,rights,station=null}) => read('mcp_invite_send',{guild,to,rank,rights,station}),
    inviteState: id => read('mcp_invite_state',{id}),
    inviteWithdraw: id => read('mcp_invite_withdraw',{id}),
    inviteDecline: id => read('mcp_invite_decline',{id}),
    inviteAccept: (id,own,label=null) => read('mcp_invite_accept',{id,own,label}),
    invitePrepare: (guild,label=null) => read('mcp_invite_prepare',{guild,label}),
    inviteAccounts: () => read('mcp_invite_accounts'),
    inviteDiscard: address => read('mcp_invite_discard',{address}),
    inviteAdmit: (guild,{code=null,id=null,rank=null,rights=null}) => read('mcp_invite_admit',{guild,code,id,rank,rights}),
    memberPreview: (guild,player,rank,rights) => read('mcp_member_preview',{guild,player,rank,rights}),
    memberSet: ({guild,player,rank,rights,reviewed}) => read('mcp_member_set',{guild,player,rank,rights,reviewed}),
    ownerGoes: guild => read('mcp_owner_goes',{guild}),
    ownerPreview: (guild,player,holder,stay) => read('mcp_owner_preview',{guild,player,holder,stay}),
    ownerSign: ({guild,player,holder,stay,typed,reviewed}) => read('mcp_owner_sign',{guild,player,holder,stay,typed,reviewed}),
    guildInbox: () => read('terminal_guild_inbox'),
    guildEntry: guildId => read('terminal_guild_door',{guildId}),
    guildMembership: guildId => read('terminal_guild_membership',{guildId}),
    guildPreview: (guildId,action,args,signer=null) => read('terminal_guild_admin_preview',{guildId,action,args,...(signer?{signer}:{})}),
    /* The guild bank: what an amount pays right now (gross, fee, net), and buying a guild's token with Alpha or another guild's token. */
    guildBankQuote: (guildId,act,amount,fromGuildId=null) => read('terminal_guild_bank_quote',{guildId,act,amount,...(fromGuildId?{fromGuildId}:{})}),
    async convertTokens(plan,current=()=>true){
      try{if(!/^0-\d{1,9}$/.test(plan.guildId)||(plan.fromDenom!=null&&!/^uguild\.0-\d{1,9}$/.test(plan.fromDenom))||![plan.amount,plan.minimum].every(n=>Number.isSafeInteger(n)&&n>0))throw Error('Enter valid amounts.');
       const account=await this.accountContext();if(!plan.operator||account?.player_id!==plan.operator)throw Error('Account changed. Review the conversion again.');
       const denom=plan.fromDenom||'ualpha',inventory=await this.transferInventory(plan.operator),coin=inventory?.assets?.find(a=>a.denom===denom&&!a.retained),held=coin&&(coin.amount_exact??coin.amount);
       if(!coin||!(typeof held==='string'?/^\d+$/.test(held):Number.isSafeInteger(held)&&held>=0)||BigInt(held)<BigInt(plan.amount))throw Error('Balance is unavailable or too low.');if(!current())throw Error('Conversion closed.');
      }catch(error){error.beforeSubmission=true;throw error;}
      return read('terminal_guild_bank_convert',{guildId:plan.guildId,amount:plan.amount,minAmountToken:plan.minimum,...(plan.fromDenom?{fromDenom:plan.fromDenom}:{}),player:plan.operator});
    },
    /* Founder accounts this app holds, and the label each is known by. */
    founders: () => read('mcp_founders'),
    founderLabel: (founder,label) => read('mcp_founder_label',{founder,label}),
    async guildApply(plan,current=()=>true){
      try{
        const roster=await read('mcp_roster',{refreshIfOlderMs:0});
        if(!plan.operator||roster?.rows?.find(r=>r.role==='primary')?.player_id!==plan.operator)throw Error('Account changed. Reopen Guild.');
        if(plan.action==='set_rank'){
          const members=await this.guildMembers(plan.guildId),member=members?.members?.find(m=>m.player_id===plan.args.player);
          if(members?.guild_id!==plan.guildId||!member||(member.rank??null)!==(plan.before?.rank??null))throw Error('Member rank changed or is unavailable. Refresh Guild.');
        }
        const fresh=await this.guildPreview(plan.guildId,plan.action,plan.args,plan.signer||null);
        if(fresh?.ok!==true||['guild_id','action','target','signed_as','payload','warnings','impact'].some(k=>JSON.stringify(fresh[k])!==JSON.stringify(plan.preview[k])))throw Object.assign(Error('Action preview changed. Review it again.'),{previewChanged:true});
        if(!current())throw Error('Guild action closed.');
      }catch(cause){
        throw Object.assign(new Error(String(cause?.message||cause)),{beforeSubmission:true,previewChanged:cause?.previewChanged===true});
      }
      const result=await read('terminal_guild_admin',{guildId:plan.guildId,action:plan.action,args:plan.args,...(plan.signer?{signer:plan.signer}:{})});
      if(result?.ok!==true)throw Error('Guild action acknowledgement unavailable.');return result;
    },
    production: (fresh=true) => read('mcp_roster',{refreshIfOlderMs:fresh?0:120000}),
    async powerMargins(group){
      const snapshot=await read('viz_wall',{scope:'armada',group_by:'substation',power_only:true});
      if(snapshot?.scope!=='armada'||!Number.isSafeInteger(snapshot.height)||snapshot.height<1||!Array.isArray(snapshot.cells))
        throw Error('Armada power snapshot unavailable.');
      const known=n=>Number.isSafeInteger(n)&&n>=0;
      const seen=new Set(),players=[];
      const missing=new Set((snapshot.unread_players||[]).map(row=>row.id));
      if(group&&snapshot.operator!==group.operator)throw Error('Account changed or unavailable. Reopen the roster in Armada.');
      const roster=[...snapshot.cells,...(snapshot.unread_players||[])];
      const members=group?new Set(group.ids):null;
      if(members){
        const recorded=new Set(roster.map(row=>row.id));
        for(const id of members)if(!recorded.has(id)){roster.push({id});missing.add(id);}
      }
      for(const row of roster){
        if(members&&!members.has(row.id))continue;

        if(!/^1-\d{1,9}$/.test(row?.id)||seen.has(row.id))throw Error('Armada power roster is inconsistent.');
        seen.add(row.id);
        const station=row.substation;
        const share=station===null?0:row.share_mw;
        const supply=known(row.capacity_mw)&&known(share)?row.capacity_mw+share:null;
        const draw=known(row.draw_mw)?row.draw_mw:null;
        const balance=known(supply)&&draw!==null?supply-draw:null;
        const margin=balance!==null&&supply>0?balance/supply*100:null;
        const state=balance===null?'unread':balance<0?'short':!supply?'idle':balance===0?'limit':margin<20?'thin':'clear';
        let reason=null;
        if(state==='unread'){
          if(missing.has(row.id))reason='No current power reading for this player.';
          else if(station&&!known(share))reason='The station share is missing from this snapshot.';
          else reason='Personal capacity or demand could not be measured.';
        }
        players.push({player_id:row.id,name:row.name||row.id,reason,station,share_mw:known(share)?share:null,
          own_mw:known(row.capacity_mw)?row.capacity_mw:null,supply_mw:known(supply)?supply:null,load_mw:draw,
          balance_mw:balance,margin_pct:margin,state,pfp_attrs:row.pfp_attrs});
      }
      return {players,height:snapshot.height,age_ms:snapshot.age_ms,coverage:Array.isArray(snapshot.unread_players)};
    },
    energy: () => read('terminal_energy',{fresh:true}),
    contributionSources:operator=>read('terminal_contribution_sources',{operator}),
    contributionSource:(operator,player,destination)=>read('terminal_contribution_source',{operator,player,destination}),
    distributeEnergy(plan){
      return read('terminal_contribute_power',{plan});
    },
    guildDistribution: (guild,station) => {
      if (!/^0-\d{1,9}$/.test(guild)) return Promise.reject(Error('An exact guild ID is required.'));
      if (station!==undefined&&!/^4-\d{1,9}$/.test(station)) return Promise.reject(Error('An exact substation ID is required.'));
      return read('viz_wall',{scope:'guild:'+guild,group_by:'substation',power_only:true,...(station?{station}:{})});
    },
    stations: station => read('viz_wall',{scope:'armada',group_by:'substation',...(station?{station}:{})}),
    orders: () => read('mcp_orders_status'),
    orderHistory: order => read('mcp_orders_history',{order,limit:100}),
    /* Which Orders each player sits out, and changing that for some of them (mcp/order_players.rs). `change` is
       {orders, on}, {set} or {hold}; the answer carries the id that puts it back. */
    orderPlayers: () => read('mcp_order_players'),
    async setOrderPlayers(players, change) {
      if (!Array.isArray(players) || !players.length || players.some(id => !/^1-\d{1,9}$/.test(id))) throw Error('Pick replicants first.');
      const r = await read('mcp_order_players_set', { players, change });
      if (!r || !Number.isFinite(r.changed)) throw Error('Change not confirmed. Read Orders before trying again.');
      return r;
    },
    undoOrderPlayers: id => read('mcp_order_players_undo', { id }),
    holdOrders: ids => read('mcp_orders_hold', { scope: { ids } }),
    resumeOrders: ids => read('mcp_orders_resume', { ids }),
    /* The last day by the hour, what an Order does next and who it leaves out, what each player's rigs come to an hour. */
    orderHours: () => read('mcp_order_hours'),
    orderOutlook: order => read('mcp_order_outlook', { order }),
    orderPace: () => read('mcp_order_pace'),
    proofOutlook: () => read('mcp_proof_outlook'),
    /* Solved proofs of ours not on the chain yet, and one of them sent now or thrown away (hasher/kept.rs). */
    proofsKept: () => read('mcp_proofs_kept'),
    sendProof: object => read('mcp_proof_send', { object }),
    dropProof: object => read('mcp_proof_drop', { object }),
    /* A pause that keeps every proof where it stands, and which kinds go first (hasher/pause.rs). */
    async pauseHashing(on) {
      const r = await read('mcp_config_set', { domain: 'hash', payload: { paused: on } });
      if (!r || r.ok !== true || !r.hash || r.hash.paused !== on) throw Error('Hashing did not ' + (on ? 'pause' : 'start') + '. Try again.');
      return r.hash;
    },
    async proofOrder(kinds) {
      if (!Array.isArray(kinds) || kinds.some(k => !['RAID', 'BUILD', 'REFINE', 'MINE'].includes(k))) throw Error('Choose the kinds of proof.');
      const r = await read('mcp_config_set', { domain: 'hash', payload: { first: kinds } });
      if (!r || r.ok !== true || !r.hash || JSON.stringify(r.hash.first) !== JSON.stringify(kinds)) throw Error('The order was not saved. Try again.');
      return r.hash;
    },
    configBundle: () => read('mcp_config_bundle'),
    /* What each of these players has built, counted by type. */
    hulls: owners => read('mcp_armada_structs', { filter: { hull_group: { owners, condition: 'all', view: 'owners' } } }),
    agentTasks: () => read('mcp_agent_tasks'),
    /* An agent's or a policy's question, answered or dismissed. */
    answerAgent: (id, value, cancelled) => read('mcp_ui_response', { response: { directive_id: id, value: value == null ? null : value, cancelled: !!cancelled } }),
    sequenceReport: taskId => read('mcp_sequence_report',{taskId}),
    agentActivity: () => read('mcp_feed_lines',{actor:'AGENT',limit:100}),
    orderActivity: name => read('mcp_feed_lines',{actor:'ORDER '+name,limit:100}),
    activity: id => read('mcp_feed_lines', {subject:{kind:'player',id},limit:100}),
    preview: (ids, behaviour) => read('mcp_behaviour_preview', {ids,behaviour}),

    /* ── Calls the rebuilt rooms make ─────────────────────────────────── */
    /* Work */
    hashEngine: () => read('list_hash_tasks'),
    /* Armada */
    holdAll: () => read('mcp_orders_hold', { scope: 'all' }),
    standDown: () => read('mcp_orders_hold', { scope: 'stand_down' }),
    resumeAll: () => read('mcp_orders_resume', {}),
    warTargets: (filter = 'all', page = 0, pageSize = 10, sort = 'ore') => read('mcp_war_targets', { filter, page, page_size: pageSize, sort }),
    doctrine: (window = '14d') => read('mcp_doctrine', { window }),
    doctrineVersions: () => read('mcp_doctrine_versions'),
    doctrineRestore: v => read('mcp_doctrine_restore', { v }),
    /* Dossier, needs you */
    async addRival(id, name, guildId) {
      if (!/^1-\d{1,9}$/.test(id)) throw Error('An exact player ID is required.');
      const payload = { kind: 'grudge', id, action: 'add' };
      if (name) payload.label = name;
      if (guildId) payload.guild_id = guildId;
      const result = await read('mcp_config_set', { domain: 'combat_lists', payload });
      const rows = result && result.lists && result.lists.grudges;
      if (!result || result.ok !== true || !Array.isArray(rows) || !rows.some(r => r && r.player_id === id)) throw Error('Change unconfirmed. Open the dossier again to check.');
      return result;
    },
    recentActivity: (limit = 12) => read('mcp_feed_lines', { limit }),
    /* Energy, guild */
    sendLookup: query => read('mcp_send_lookup', { query }),
    heldGuilds: () => read('mcp_held_guilds'),
    /* Energy ▸ Allocations and Stations (power_grid.rs): your sources, the allocations you run, every station with
       its guilds; one station opened; an act's preview, and the act signed against that preview's key. */
    grid: () => read('mcp_grid'),
    gridStations: () => read('mcp_grid_stations'),
    /* Who may do what on a guild and its stations (access.rs). A change is previewed, then signed against that preview. */
    access: guild => read('mcp_access',guild?{guild}:{}),
    accessStation: (station,guild) => read('mcp_access_station',{station,...(guild?{guild}:{})}),
    accessPlayer: (guild,player) => read('mcp_access_player',{guild,player}),
    accessPreview: changes => read('mcp_access_preview',{changes}),
    accessSet: (changes,reviewed) => read('mcp_access_set',{changes,reviewed}),
    /* What your power will do (power_outlook.rs): the four answers over the grid, the day ahead, each loss played out
       (as if an allocation carried other power, when asked), and what the market rented each of the last thirty days. */
    powerOverview: () => read('mcp_power_overview'),
    powerOutlook: subject => read('mcp_power_outlook',subject?{subject}:{}),
    powerLosses: (subject,loss,route) => read('mcp_power_losses',{...(subject?{subject}:{}),...(loss?{loss}:{}),...(route?{allocation:route.id,powerMw:route.power_mw}:{})}),
    powerRented: () => read('mcp_power_rented'),
    gridStation: (station,view,find,page) => read('mcp_grid_station',{station,...(view?{view}:{}),...(find?{find}:{}),...(page?{page}:{})}),
    gridPreview: (act,args) => read('mcp_grid_preview',{act,args}),
    async gridAct(act,args,reviewed) {
      if (!/^[0-9a-f]{64}$/.test(reviewed||'')) throw Error('Review it first.');
      return read('mcp_grid_act',{act,args,reviewed});
    },
    foundPlan: () => read('terminal_found_plan_get'),
    foundPlanPreview: choices => read('terminal_found_plan_preview', { choices }),
    foundPlanStart: choices => read('terminal_found_plan_start', choices ? { choices } : {}),
    foundPlanAbandon: () => read('terminal_found_plan_abandon'),
    /* Messages */
    unread: () => read('matrix_unread'),
    commsIdentities: () => read('matrix_state'),
    people: (guildId, query) => read('matrix_people', { guildId, query: query || null }),
    group: (guildId, playerIds, name) => read('matrix_group', { guildId, playerIds, name: name || null }),
    leaveRoom: (guildId, roomId, expectedActor) => read('matrix_leave', { guildId, roomId, expectedActor }),
    statusSharing: (guildId, enabled) => read('matrix_status_sharing', { guildId, enabled }),
    openAgreement: (providerId, capacity, duration) => read('matrix_agreement_open', { providerId, capacity, duration }),
    /* System */
    mutateTransaction: (op, id) => read('mcp_tx_mutate', { op, id }),
    agentAccess: () => read('get_mcp_config'),
    saveAgentAccess: enabled => read('set_mcp_enabled', { enabled }),
    updateInfo: () => read('check_for_update'),
    updaterSupported: () => read('updater_supported'),
    downloadUpdate: () => read('download_and_install_update'),
    relaunch: () => read('relaunch_app'),
    openUrl: url => read('open_url', { url }),
    soundCueReset: id => read('sound_mount_delete', { id }),
    exportLogBundle: () => read('export_log_bundle'),
    /* Intel */
    gameStats: () => read('mcp_game_stats_snapshot'),
    contest: () => read('mcp_contest'),
    influence: (path, query) => read('terminal_influence', { path, query: query || null }),
    influenceMe: contest => read('terminal_influence_me', { contest }),
    influenceHunt: (contest, rival) => read('terminal_influence_hunt', { contest, rival }),
    grassRecent: (limit = 300) => read('mcp_grass_recent', { limit }),
    feed: args => read('mcp_feed_lines', args || {}),
    /* The moment somebody was last here: Since You Left counts from it. */
    feedSeen: at => read('mcp_feed_mark_seen', { at_ms: at }),
    /* A history line's own way back (its `inverse`): an Order revision, a hold or resume, or one struct act. */
    undoAct(inverse) {
      const act = inverse && inverse.act, args = (inverse && inverse.args) || {};
      if (act === 'orders_revert') return read('mcp_orders_revert', { rev: args.rev });
      if (act === 'orders_redo') return read('mcp_orders_redo', { rev: args.rev });
      if (act === 'orders_resume') return read('mcp_orders_resume', { ids: args.ids });
      if (act === 'orders_hold') return read('mcp_orders_hold', { scope: args.scope });
      if (act === 'order_players_undo') return read('mcp_order_players_undo', { id: args.id });
      if (typeof act !== 'string' || !act || typeof args.player !== 'string') throw new Error('This act has no way back here.');
      return read('mcp_struct_act', { player: args.player, action: act, args });
    },
    /* One struct switched on or off (the map's own act, mcp_struct_act): the struct's owner signs. */
    structSwitch(owner, structId, on) {
      if (!/^1-\d{1,9}$/.test(String(owner || '')) || !/^5-\d{1,9}$/.test(String(structId || ''))) throw new Error('A struct and its owner are needed.');
      return read('mcp_struct_act', { player: owner, action: on ? 'activate' : 'deactivate', args: { player: owner, struct_id: structId } });
    },
    timeline: args => read('viz_timeline', args || {}),
    harm: (window = '30d') => read('mcp_harm', { window }),
    notifyRouteSet: (row, dest, on) => read('mcp_notify_route_set', { row, dest, on }),
    /* Planet names for the ids a screen shows: {names: {'2-223': 'Oymop Major'}} (an unnamed planet is left out). */
    planetNames: ids => read('mcp_planet_names', { ids }),
    /* Planets whose name contains the words typed: {found: [{planet_id, planet_name, owner, owner_name}]}. */
    planetSearch: query => read('mcp_planet_names', { query }),
    // R2: reads (app round 5) — mcp/r2_reads.rs. Absent readings arrive as null, never 0.
    /* Who holds a guild's token: {guild_id, denom, total, truncated, unresolved, holders: [{kind: player|guild|address, id?, name,
       treasury, amount (base units, string), share, guild_id, guild_name, stance, member}]}. */
    tokenHolders: guildId => read('mcp_token_holders', { guildId }),
    /* Alpha in and out a day (UTC days, ualpha): {player, days, rows: [{day, start_ms, in_ualpha|null, out_ualpha|null, partial}]}. */
    alphaDays: (player, days) => read('mcp_alpha_days', { ...(player ? { player } : {}), days: days || 14 }),
    /* What each queued proof pays and whether its owner is dark: {proofs: {<task id>: {task_type, owner, owner_name, owner_dark, victim, payoff}}}. */
    proofWorth: extra => read('mcp_proof_worth', extra && extra.length ? { extra } : {}),
    /* Their raiders on our players, by name: {guild_id, from_ms, raiders: [{player_id, name, raids, landed, ore, last_ms}]}. */
    guildRaiders: guild => read('mcp_guild_raiders', { guild }),
    // G2: recorded reads (app round 5) — mcp/join_record.rs, mcp/device_activity.rs. Absent readings are null, never 0.
    /* Who stayed per station of a guild, from the app's own join record: {guild_id, from_ms, since_ms, covered: {d7, d14},
       entry_substation_id, stations: [{station, entry, d7: {joined, stayed, left, unread, pct|null}, d14: {…}}],
       unplaced: {d7, d14}, replicants_left_out}. pct is null while a window is not covered or nobody joined there.
       (mcp_devices carries each address's `activity`: {span_days, since_ms, days: [{start_ms, used|null, uses|null}]}.) */
    entryStayed: guildId => read('mcp_entry_stayed', guildId ? { guildId } : {}),
    // R4: reads (app round 5) — mcp/r4_reads.rs. Absent readings arrive as null, never 0.
    /* The raid proof race on a planet: {planet_id, status: armed|arriving, raider: {player_id, fleet_id, ours}|null, owner, shield,
       block_start_raid, height, age_blocks, difficulty_now, proof_bits, our_rate_hps, their_rate_hps, est_seconds_at_their_rate,
       est_range_at_their_rate: [lo, hi], est_seconds_at_our_rate, est_range_at_our_rate, answer_window_seconds,
       answer_basis: their_rate|our_rate|null, blocks_left, secs_per_block, read_at_ms}. raiderId: our planned lead (from arrival). */
    raidRace: (planetId, raiderId) => read('mcp_raid_race', { planetId, ...(raiderId ? { raiderId } : {}) }),
    /* Who guards whom across the roster: {players, team, edges: [{guard, guard_owner, guard_type, guard_ambit, guard_online, ward,
       ward_owner, ward_type, ward_ambit, role: block|counter}], edges_total, unguarded: [{struct, owner, type, ambit}],
       totals: {guards, block, counter, unguarded, unguarded_by_ambit}, height, age_ms}. */
    guardWeb: () => read('mcp_guard_web', {}),
    /* What each target's online weapons reach of our lead's fleet: {lead, lead_fleet, lead_ambits, rows: [{planet, owner, read,
       fleet_home, hits|null, by_ambit, by_type: [{type, n}], cannons}]}. */
    hitsUs: (lead, planets) => read('mcp_hits_us', { lead, planets }),
    /* The targets one weapon reaches on a planet, with the rules' odds: {struct_type, weapon, damage, shots, charge, reaches, cannons,
       cannon_fires_back, out_of_reach, targets: [{struct_id, owner, type_name, ambit, health, max_health, evade, expected_damage,
       shots_to_kill, kills_now, blocked_by, guards, fires_back, effect: cmd|cannon|shield|null, shield_drop}]}. */
    inReach: (planetId, structId, weapon) => read('mcp_in_reach', { planetId, structId, weapon: weapon || 'primary' }),
    // AS: the siege plan (app round 8) — mcp/siege_plan.rs. Absent readings arrive as null, never 0.
    /* A shut planet's siege for our lead (the primary when none is named): {planet_id, owner, shield, ore, open, why_open,
       their_cmd: {struct_id, type_name, ambit, health, max_health, online, home, fleet_id}|null, their_charge,
       guards: [{struct_id, type_name, ambit, health, max_health, online, blocks, order|null, why_not: away|offline|ambit|unblockable|null,
       counters, counter|null, counter_reaches}], lead: {player_id, fleet_id, home, at_home, charge, cmd}|null, reaches,
       shooter: {struct_id, type_name, ambit, weapon, damage, shots, charge, control, armour_piercing, reaches, hit_chance, certain}|null,
       shots: [{n, at_blocks, at_seconds, hit, type_name, soaked, health_before, health_after, destroyed, back}], shots_total,
       expected_shots, kills, charge_total, kill_blocks, kill_seconds, counters_first_shot, counters_total, attacker_dies_at_shot,
       others: [{struct_id, type_name, ambit, weapon, shots, charge, kills, back_per_shot, dies_at_shot}],
       their_answer: {struct_id, type_name, ambit, shots, charge, kills, kill_seconds, back_per_shot, dies_at_shot, target}|null,
       rebuild: {range, build_charge, seconds_range, basis}|null, proof: {range, seconds_range, seconds_p50, basis}|null,
       seized_seconds_range, rebuilt_seconds_range, exposed: {planet, ore, seconds_range, at_home}|null, signs, secs_per_block}. */
    /* Both fleets of raids not yet sent (mcp/raid_sides.rs); `raiders` = these of ours, else every one who raids. */
    raidSides: (planets, raiders) => read('mcp_raid_sides', { planets, ...(raiders ? { raiders } : {}) }),
    /* Looks for targets once, sending nobody (the Raid Order's own scan keeps them fresh when it is on). */
    /* One finished raid of a planet, by when it ended: its log, its shots and who it names. */
    raidReplay: (planetId, endMs) => read('mcp_raid_replay', { planetId, endMs }),
    warLook: () => read('mcp_war_look', {}),
    siegePlan: (planetId, lead) => read('mcp_siege_plan', { planetId, ...(lead ? { lead } : {}) }),
    // F9: a build's preview (app round 9) — mcp/r4_reads.rs mcp_build_preview. Power in milliwatts; absent readings are null.
    /* {player, type_id, type_name, category, place, ambit, slot, free_slots, slots, draw_mw, passive_draw_mw, spare_mw, online,
       build_limit, built, charge: {need, has, ready_at_block}, fleet_home, command_online, build_range,
       proof: {range, seconds_range, seconds_p50, basis}|null, shield, max_health, refusals: [{code, words}], ok, height}. */
    buildPreview: (player, structType, ambit, slot) => read('mcp_build_preview', { player, structType, ambit, ...(slot == null ? {} : { slot }) }),
    // C2: guild reads (app round 5).
    /* Every guild's people from the Telemetry crawl (onboarding.rs terminal_onboarding, cached): {guilds: [{id, players,
       replicants, active}]}; with no filter `players` counts humans only, `replicants` the replicant watermark's. */
    guildPeople: () => read('terminal_onboarding', {}),
    /* A Behaviour document whose fleet is a simulator fleet (validated, not saved): {base, profile, preview}. `fleet` is a
       battle code (its player side is read) or units [{type, ambit}]. */
    behaviourFromLayout: (fleet, base, id, label) => read('mcp_behaviour_from_layout', { ...(typeof fleet === 'string' ? { battle: fleet } : { units: fleet }), base: base || 'raider', id, label }),
    // R: signers (app round 5) — mcp/chain_acts.rs. Every *Preview answers {ok, act, title, verb, tone, rows, problems,
    // warnings, signs_as, messages, review_key, sign}; sign() signs exactly what was previewed (Shell.ticket's sign).
    ...(() => {
      const preview = (act, args) => read('mcp_chain_act_preview', { act, args }).then(p =>
        Object.assign(p, { sign: () => read('mcp_chain_act_sign', { act, args, reviewed: p.review_key }) }));
      const mine = player => (player ? { player } : {});
      const mapAct = (player, action, args) => {
        if (!/^1-\d{1,9}$/.test(String(player || ''))) throw new Error('An exact player ID is required.');
        return read('mcp_struct_act', { player, exactPlayer: true, action, args });
      };
      return {
        chainActPreview: preview,
        async chainActSign(act, args, reviewed) {
          if (!/^[0-9a-f]{64}$/.test(reviewed || '')) throw Error('Review it first.');
          return read('mcp_chain_act_sign', { act, args, reviewed });
        },
        structTrashPreview: structId => preview('struct_trash', { struct_id: structId }),
        structsPowerOffPreview: structIds => preview('struct_power_off', { struct_ids: structIds }),
        playerPfpPreview: (pfp, player) => preview('player_pfp', { pfp, ...mine(player) }),
        playerRenamePreview: (name, player) => preview('player_rename', { name, ...mine(player) }),
        planetRenamePreview: (planet, name) => preview('planet_rename', { planet, name }),
        stationPfpPreview: (station, pfp) => preview('station_pfp', { station, pfp }),
        objectRightsPreview: (object, player, permissions) => preview('object_set_rights', { object, player, permissions: String(permissions) }),
        addressGrantPreview: (address, permissions) => preview('address_grant', { address, permissions: String(permissions) }),
        addressRevokeRightsPreview: (address, permissions) => preview('address_revoke_rights', { address, permissions: String(permissions) }),
        addressSetRightsPreview: (address, permissions) => preview('address_set_rights', { address, permissions: String(permissions) }),
        addressRevokePreview: address => preview('address_revoke', { address }),
        primaryAddressPreview: address => preview('primary_address', { address }),
        deviceApprovePreview: (code, activationId, manage, assets) => preview('address_register', { code, activation_id: activationId, manage: !!manage, assets: !!assets }),
        guildConfiscatePreview: (guild, from, amount) => preview('guild_confiscate', { guild, from, amount: String(amount) }),
        stationConnectPreview: (station, player) => preview('station_connect', { station, ...mine(player) }),
        stationDisconnectPreview: player => preview('station_disconnect', mine(player)),
        /* Devices: this player's addresses, and pairing a new device (the approving side). */
        devices: player => read('mcp_devices', mine(player)),
        deviceCodeCreate: () => read('mcp_device_code_create'),
        devicePending: (code, activationId) => read('mcp_device_pending', { code, activationId }),
        deviceCodeDeny: (code, activationId) => read('mcp_device_code_deny', { code, activationId }),
        /* The map's own door (mcp_struct_act), signed as the owner: fleet home, scrap, power off several. */
        fleetRetreat: (player, fleetId) => mapAct(player, 'retreat', { fleet_id: fleetId }),
        fleetRecall: (player, fleetId) => mapAct(player, 'recall', { fleet_id: fleetId }),
        structScrap: (owner, structId) => mapAct(owner, 'trash', { struct_id: structId }),
        structsOff: (owner, structIds) => mapAct(owner, 'deactivate_batch', { struct_ids: structIds })
      };
    })(),
    // G1: Ask the guild for power (matrix/power_ask.rs). A message in the guild room, not a chain act: nothing is signed.
    ...{
      /* What the ask says and where it goes ({player_id, name, rank, guild_id, guild_name, substation_id, share_mw,
         connections, short_mw, room_id, room_name, open}); refuses in the backend's words (no guild room, Comms not signed in). */
      powerAskPreview: () => read('mcp_power_ask_preview'),
      powerAsk(needMw) {
        if (!(Number(needMw) >= 1)) return Promise.reject(Error('Name the power to ask for.'));
        return read('mcp_power_ask_send', { needMw: Math.round(Number(needMw)) });
      },
      /* {mine: your standing ask or its answer, or null; answerable: the asks this install may answer, as Needs you holds them}. */
      powerAskState: () => read('mcp_power_ask_state'),
      powerAskDone(eventId) {
        if (!/^\$\S{1,254}$/.test(String(eventId || ''))) return Promise.reject(Error('That is not an ask.'));
        return read('mcp_power_ask_done', { eventId });
      },
    },
    // D2: Assets / Work / System gaps (app round 5).
    ...(() => {
      const WHO = /^(5|1)-\d{1,9}$/, PLANET = /^2-\d{1,9}$/;
      return {
        /* The planet a struct stands on, or a player holds, from the chain's own record (mcp_object_records, eight ids a
           read): {<id>: <planet id>}. A struct not on a planet, a player with none, or one not read, is left out. */
        async planetsOf(ids) {
          const facts = await this.placesOf(ids), out = {};
          for (const [id, f] of Object.entries(facts)) if (f.planet) out[id] = f.planet;
          return out;
        },
        /* The same records with whose each is: {<id>: {planet|null, owner|null}} (a struct's owner; a player owns itself). */
        async placesOf(ids) {
          const want = [...new Set((ids || []).map(String).filter(id => WHO.test(id)))].slice(0, 48), out = {};
          for (let i = 0; i < want.length; i += 8) {
            const r = await read('mcp_object_records', { ids: want.slice(i, i + 8) });
            for (const rec of (r && Array.isArray(r.records) ? r.records : [])) {
              const s = rec && rec.record && (rec.record.Struct || rec.record.struct), pl = rec && rec.record && (rec.record.Player || rec.record.player);
              if (s) out[rec.id] = { planet: PLANET.test(String(s.locationId || '')) && (s.locationType == null || /planet/i.test(String(s.locationType))) ? String(s.locationId) : null, owner: /^1-\d{1,9}$/.test(String(s.owner || '')) ? String(s.owner) : null };
              else if (pl) out[rec.id] = { planet: PLANET.test(String(pl.planetId || '')) ? String(pl.planetId) : null, owner: rec.id };
            }
          }
          return out;
        },
        /* The Cluster's record of work other players did for you (crew_pay.rs credits: each checked against the chain's
           EventHashSuccess receipt): {credits: [{ts_ms, helper_player, object_id, category, difficulty, tx_hash, …}]}. */
        workDoneForYou: () => read('crew_ledger', {}),
      };
    })(),
    // R3: Energy backend gaps (app round 5).
    ...(() => {
      const ID = /^\d{1,2}-\d{1,9}$/;
      return {
        /* Burning Alpha into a generator (ticket_acts `infuse` with a generator): previewed, then signed as that preview's signer. */
        generatorInfusePreview: (generator, alpha) => read('mcp_ticket_preview', { act: 'infuse', args: { generator, alpha } }),
        generatorInfuse(generator, alpha, expectSigner) {
          if (!/^5-\d{1,9}$/.test(String(generator || '')) || !(Number(alpha) > 0)) throw Error('A generator and an amount are needed.');
          return read('mcp_ticket_sign', { act: 'infuse', args: { generator, alpha, ...(expectSigner ? { expect_signer: expectSigner } : {}) } });
        },
        /* One energy object's history (charts.rs `energy`): metric 'power' (a station's draw, an allocation's power, a reactor's,
           an offer's sold load) or 'earned' (an offer, a day). values: one per slot, null where nothing was recorded; peak: the
           highest reading or null; recorded: whether anything was. */
        async energySeries(metric, subject, windowS, points) {
          if (!ID.test(String(subject || ''))) throw Error('An object id is needed.');
          const r = await read('terminal_chart_series', { series: [{ source: 'energy', metric, subject }], windowS, points });
          const s = (r && r.series && r.series[0]) || {};
          if (s.error) throw Error(s.error);
          const values = Array.isArray(s.values) ? s.values.map(v => (typeof v === 'number' && Number.isFinite(v) ? v : null)) : [];
          const seen = values.filter(v => v != null);
          return { values, unit: s.unit || null, peak: seen.length ? Math.max(...seen) : null, last: seen.length ? seen[seen.length - 1] : null, recorded: seen.length > 0, window_s: windowS, step_ms: r && r.step_ms };
        },
        /* ADD rights by name on an object, keeping the rest (PermissionGrantOnObject) — LET <NAME> RENT. */
        objectGrantPreview: (object, player, permissions) => read('mcp_chain_act_preview', { act: 'object_grant_rights', args: { object, player, permissions: String(permissions) } })
          .then(p => Object.assign(p, { sign: () => read('mcp_chain_act_sign', { act: 'object_grant_rights', args: { object, player, permissions: String(permissions) }, reviewed: p.review_key }) })),
        /* RENT: an open offer, or a guild-only one you were let into (the backend checks the right before signing);
           plan.owner = who pays and holds it (you, or a guild you may spend for). */
        async rentEnergy(plan, current = () => true) {
          try {
            const energy = await this.energy();
            if (energy?.player_id !== plan.player || (energy.substation?.id !== plan.substation && !(plan.landing && plan.landing === plan.substation && /^4-\d{1,9}$/.test(plan.landing)))) throw Error('Account or destination changed. Reopen the rental review.');
            const market = await this.energyMarket(), offer = market?.providers?.find(p => p.id === plan.provider);
            if (!offer || !['openMarket', 'guildMarket'].includes(offer.policy) || ['rate_amount', 'rate_denom', 'rate_capacity', 'capacity_min', 'capacity_max', 'duration_min', 'duration_max'].some(k => offer.provider?.[k] !== plan.terms[k])) throw Error('Published terms changed. Review the current offer.');
            if (plan.owner != null && !/^(0|1)-\d{1,9}$/.test(String(plan.owner))) throw Error('A rental is paid for by a player or a guild.');
            if (!current()) throw Error('Rental review closed.');
          } catch (error) {
            const refusal = new Error(String(error.message || error)); refusal.beforeSubmission = true; throw refusal;
          }
          return read('mcp_energy_rent', { providerId: plan.provider, capacity: plan.capacity, duration: plan.duration, ...(plan.landing ? { substationId: plan.landing } : {}), ...(plan.owner && plan.owner !== plan.player ? { ownerId: plan.owner } : {}) });
        }
      };
    })(),
    // Z (app round 5): a rally posted as the founder account of yours that answers for its guild, through that
    // account's own Comms session (mcp_guild_command's `session_key`); in the guild you serve in it is postRally.
    ...(() => ({
      async postRallyAs(plan, current = () => true) {
        if (!plan.sessionKey || plan.sessionKey === plan.guildId) return this.postRally(plan, current);
        try {
          if (!/^0-\d{1,9}#1-\d{1,9}$/.test(String(plan.sessionKey)) || String(plan.sessionKey).split('#')[0] !== plan.guildId) throw Error('Account or guild changed. Reopen the rally.');
          const command = await this.guildCommand(plan.guildId);
          if (command?.guild !== plan.guildId || command.session_key !== plan.sessionKey || command.me?.player !== plan.operator || command.me?.rights?.rally !== true) throw Error('Account or rally permission changed. Reopen the rally.');
          const roster = await this.guildMembers(plan.guildId), member = roster?.members?.find(row => row.player_id === plan.member);
          if (roster?.guild_id !== plan.guildId || !member?.under_attack || member.planet_id !== plan.planet || ['by', 'fleet', 'home'].some(key => (member.under_attack[key] ?? null) !== (plan.observedRaid?.[key] ?? null))) throw Error('Raid observation changed. Review the member again.');
          if (window.ConsoleOpenRaidRally && window.ConsoleOpenRaidRally(command.rallies, plan.member, plan.planet, member.under_attack)) throw Error('An open rally already covers this raid.');
          if (!current()) throw Error('Rally review closed.');
        } catch (error) { const refusal = new Error(String(error.message || error)); refusal.beforeSubmission = true; throw refusal; }
        return read('matrix_rally_post', { guild_id: plan.sessionKey, planet: plan.planet, member: plan.member, attacker: plan.attacker || null, fleet: plan.fleet || null, home: plan.home || null, asks: plan.asks, direct: !!plan.direct, words: plan.note || '' });
      },
    }))(),
    // Z2 (app round 5): a rally answered, and its target claimed, as the founder account of yours that answers for its
    // guild (mcp_guild_command's `session_key`, `0-16#1-5124`); in the guild you serve in each is updateRally.
    // plan: { guildId, operator, sessionKey, eventId, roomId, frame } + { answer, on } | { release }.
    ...(() => {
      async function seat(S, plan, current, check) {
        try {
          if (!/^0-\d{1,9}#1-\d{1,9}$/.test(String(plan.sessionKey)) || String(plan.sessionKey).split('#')[0] !== plan.guildId || String(plan.sessionKey).split('#')[1] !== plan.operator) throw Error('Account or guild changed. Reopen the rally.');
          const command = await S.guildCommand(plan.guildId);
          if (command?.guild !== plan.guildId || command.session_key !== plan.sessionKey || command.me?.player !== plan.operator || command.signs_as?.id !== plan.operator) throw Error('Account or guild changed. Reopen the rally.');
          const rally = (command.rallies || []).find(row => row.event_id === plan.eventId && (!plan.roomId || row.room_id === plan.roomId));
          if (!rally || rally.closed || JSON.stringify(rally.rally) !== JSON.stringify(plan.frame)) throw Error('Rally changed or closed. Refresh coordination.');
          check(rally);
          if (!current()) throw Error('Rally review closed.');
        } catch (error) { const refusal = new Error(String(error.message || error)); refusal.beforeSubmission = true; throw refusal; }
      }
      const spoke = (r, plan) => { if (!r || r.ok !== true || r.as !== plan.operator) throw Error('Rally acknowledgement unavailable.'); return r; };
      return {
        async answerRallyAs(plan, current = () => true) {
          if (!plan.sessionKey || plan.sessionKey === plan.guildId) return this.updateRally(Object.assign({}, plan, { action: 'answer' }), current);
          await seat(this, plan, current, rally => {
            if (![':contributing:', ':cant:'].includes(plan.answer) || typeof plan.on !== 'boolean') throw Error('Unsupported response.');
            const recorded = Array.isArray(rally.my_answers) ? rally.my_answers.includes(plan.answer) : rally.mine === plan.answer;
            if (recorded === plan.on) throw Error('Your response changed. Reopen the rally.');
          });
          return spoke(await read('mcp_rally_answer_as', { guild_id: plan.sessionKey, event_id: plan.eventId, answer: plan.answer, on: plan.on }), plan);
        },
        async claimRaidAs(plan, current = () => true) {
          if (!plan.sessionKey || plan.sessionKey === plan.guildId) return this.updateRally(Object.assign({}, plan, { action: 'claim', release: !!plan.release }), current);
          await seat(this, plan, current, rally => {
            if (plan.release) { if (rally.claim?.player !== plan.operator) throw Error('This claim is no longer yours.'); }
            else if (!rally.rally?.asks?.includes('raid') || !rally.rally.home || (rally.claim && rally.claim.player !== plan.operator)) throw Error('Target is unavailable or claimed by another member.');
          });
          return spoke(await read('mcp_rally_claim_as', { guild_id: plan.sessionKey, event_id: plan.eventId, release: !!plan.release }), plan);
        },
      };
    })()
  };
})();
