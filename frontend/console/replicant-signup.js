/* Create a single Replicant. Automatic births remain in the replication queue. */
(function(){
  'use strict';
  const roles={productive:'Productive',raider:'Raider',bait:'Bait'};
  window.ConsoleReplicantSignup=({services,inspect,node,button,facts,operator})=>inspect('Create one Replicant',async(body,current)=>{
    const status=node('p','Reading active guild…');
    status.setAttribute('role','status');body.append(status);
    const key='structs.console.signup.'+operator;
    try{
      const account=await services.accountContext();if(!current())return;
      if(account?.player_id!==operator||!/^1-\d{1,9}$/.test(operator)||!/^0-\d{1,9}$/.test(account.guild_id))throw Error('Current player and guild are required.');
      const request={owner:operator,guild_id:account.guild_id};
      const form=node('form',null,'order-settings'),fields=node('fieldset'),review=node('section');
      fields.append(node('legend','Replicant'));
      form.classList.add('replicant-signup');
      function field(title,control){const label=node('label',title);label.append(control);fields.append(label);}
      const name=node('input'),role=node('select'),index=node('input');
      name.minLength=3;name.maxLength=20;
      name.placeholder='Use a generated callsign';field('Name',name);
      for(const [value,title] of Object.entries(roles)){const option=node('option',title);option.value=value;role.append(option);}
      field('Starting role',role);
      index.type='number';index.min='1';index.max='2147483647';index.step='1';index.placeholder='Next free';
      field('Wallet index (HD)',index);
      const preview=button('Review Replicant',()=>{});preview.type='submit';fields.append(preview);form.append(fields);body.append(form,review);
      let serial=0;
      status.textContent='Guild '+account.guild_id+' · Acting account '+operator;
      function readPlayer(plan,row){
        const id=row?.player_id;
        if(!row || row.index!==plan.index || !row.address)return false;
        facts(review,[['Replicant',row.name],['Wallet index',row.index],['Address',row.address],['Player ID',id||'Pending']]);
        if(!/^1-\d{1,9}$/.test(id||'')||id===operator)return false;
        const open=node('a','Open Replicant '+id);open.href='#lab/lookup/object/'+id;
        open.onclick=()=>body.closest('dialog')?.close();review.append(open);return true;
      }
      function clearRecord(plan){
        if(JSON.parse(localStorage.getItem(key)||'null')?.index===plan.index)localStorage.removeItem(key);
      }
      function receipt(plan,msg,made=null){
        form.hidden=true;review.replaceChildren();status.textContent=msg;
        if(readPlayer(plan,made)){clearRecord(plan);return;}
        const actions=node('div',null,'actions');
        const check=button('Check wallet index '+plan.index,async()=>{
          if(!current()||check.disabled)return;check.disabled=true;
          try{
            const result=await services.replicantSignup({...plan,mode:'lookup'});
            if(!current())return;
            if(result?.owner!==operator||result.index!==plan.index)throw Error('Roster response did not match.');
            receipt(plan,result.player?'Registered at wallet index '+plan.index+'.':'No Replicant recorded at wallet index '+plan.index+' yet.',result.player);
          }catch(error){if(current())status.textContent=String(error.message||error);}
          finally{check.disabled=false;}
        });
        actions.append(check,button('Back to form',()=>{
          clearRecord(plan);review.replaceChildren();fields.disabled=false;form.hidden=false;status.textContent='Guild '+account.guild_id;name.focus();
        }));review.append(actions);
      }
      const saved=JSON.parse(localStorage.getItem(key)||'null');
      if(saved?.owner===operator&&Number.isInteger(saved.index))receipt(saved,'Previous signup · '+saved.reviewed_name);
      form.oninput=()=>{serial++;review.replaceChildren();preview.disabled=false;status.textContent='Guild '+account.guild_id+' · Acting account '+operator;};
      form.onsubmit=async e=>{
        e.preventDefault();if(!current()||preview.disabled||!form.reportValidity())return;
        const turn=++serial,chosen=index.value===''?null:index.valueAsNumber;
        const draft={...request,name:name.value.trim()||null,index:chosen,role:role.value};
        review.replaceChildren();preview.disabled=true;status.textContent='Checking the wallet index and guild power…';
        try{
          const plan=await services.replicantSignup({...draft,mode:'preview'});
          if(!current()||turn!==serial)return;
          if(plan?.owner!==operator||plan.guild_id!==request.guild_id||plan.role!==draft.role||!Number.isInteger(plan.index)||plan.index<1||plan.index>2147483647||(chosen!==null&&plan.index!==chosen)||!plan.name)throw Error('Signup preview changed. Review again.');
          const exact={...draft,index:plan.index,reviewed_name:plan.name};
          fields.disabled=true;form.hidden=true;status.textContent='Review signup';
          facts(review,[['Replicant',plan.name],['Starting role',roles[plan.role]],['Wallet index',plan.index],['Guild',plan.guild_id],['Acting account',operator]]);
          review.append(node('p','This signs up one Replicant with the guild. Open its player profile to explore its first planet.'));
          const actions=node('div',null,'actions');review.append(actions);
          const edit=button('Edit',()=>{review.replaceChildren();fields.disabled=false;form.hidden=false;status.textContent='Guild '+account.guild_id;name.focus();});
          const create=button('Create Replicant',async()=>{
            if(!current()||create.disabled)return;create.disabled=edit.disabled=true;
            try{
              const existing=JSON.parse(localStorage.getItem(key)||'null');
              if(existing){receipt(existing,'Check the previous signup.');return;}
              localStorage.setItem(key,JSON.stringify(exact));
              status.textContent='Signing up '+plan.name+' at wallet index '+plan.index+'…';
              const result=await services.replicantSignup({...exact,mode:'create'});
              if(!current())return;
              if(result?.owner!==operator||result.index!==plan.index||result.player?.index!==plan.index||result.player?.name!==plan.name||!result.player.address)throw Error('Signup receipt did not match.');
              receipt(exact,result.player.player_id?'Replicant registered.':'Registered · waiting for the player ID.',result.player);
            }catch(error){if(current())receipt(exact,String(error.message||error));}
          },'primary');actions.append(create,edit);create.focus();
        }catch(error){if(current()&&turn===serial)status.textContent=String(error.message||error);}
        finally{if(current()&&turn===serial)preview.disabled=false;}
      };
    }catch(error){if(current())status.textContent=String(error.message||error);}
  });
})();
