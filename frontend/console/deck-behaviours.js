/* The saved Replicant operator deck uses the same Behaviour records as Armada. */
(function(){
  'use strict';
  window.ConsoleDeckBehaviours=({host,services,node,button,facts,inspect,current})=>{
    const heading=node('h3','Behaviours'),status=node('p'),content=node('div',null,'table-scroll');
    status.setAttribute('role','status');
    const refresh=button('Refresh Behaviours',load);
    host.append(heading,refresh,status,content);
    async function load(){
      refresh.disabled=true;content.replaceChildren();status.textContent='Reading Behaviours…';
      try{
        const [data,account]=await Promise.all([services.profiles(),services.accountContext().catch(()=>null)]);
        if(!current())return;
        if(!Array.isArray(data?.profiles))throw Error('Behaviour records unavailable.');
        const profiles=data.profiles.filter(p=>p.id&&p.id!=='founder');
        if(!profiles.length){status.textContent='No Replicant Behaviours.';return;}
        const table=node('table'),head=node('thead'),columns=node('tr'),rows=node('tbody');
        for(const title of ['Behaviour','Explicit assignments','Replication weight','Temperament']){
          const th=node('th',title);th.scope='col';columns.append(th);
        }
        head.append(columns);table.append(head,rows);
        for(const profile of profiles){
          const row=node('tr'),identity=node('th');identity.scope='row';
          identity.append(button(profile.label||profile.id,()=>window.ConsoleBehaviourInspection({
            services,node,button,facts,inspect,profileId:profile.id,operator:account?.player_id
          }),'text-button'));
          const assigned=data.assigned?(data.assigned[profile.id]??0):'Unknown';
          row.append(identity,node('td',assigned),node('td',profile.replication_weight??'Unknown'),node('td',profile.temperament_label||'Unknown'));
          rows.append(row);
        }
        content.append(table);status.textContent='';
      }catch(error){if(current())status.textContent='Behaviours unavailable. '+String(error.message||error);}
      finally{if(current())refresh.disabled=false;}
    }
    load();
  };
})();
