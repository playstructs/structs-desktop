(function(){
  'use strict';
  const sorts={ratio:'Alpha per token',collateral:'Collateral (Alpha)',supply:'Token supply'};

  function amount(bank,key){
    const value=Object.hasOwn(bank,key+'_exact')?bank[key+'_exact']:bank[key];
    if(typeof value==='string'?/^\d+$/.test(value):Number.isSafeInteger(value)&&value>=0)return BigInt(value);
    return null;
  }

  window.ConsoleGuildBanks=({host,node,button,services,current,card,initial})=>{
    let banks=[],generation=0;
    const title=card?node('h3',card.title||'Guild banks'):null;
    const filter=node('input'),sort=node('select'),status=node('p'),results=node('div');
    filter.type='search';filter.placeholder='Find guild or token';filter.setAttribute('aria-label',filter.placeholder);
    const label=node('label','Sort by ');
    for(const [value,name] of Object.entries(sorts)){
      const option=node('option',name);option.value=value;sort.append(option);
    }
    label.append(sort);sort.value=card?.params?.sort||'ratio';
    const refresh=button('Refresh banks',()=>load());
    const controls=node('div',null,'actions');controls.append(filter,label,refresh);
    status.setAttribute('role','status');host.replaceChildren(...(title?[title]:[]),controls,status,results);

    function draw(){
      const query=filter.value.trim().toLowerCase(),metric=sort.value;
      const rows=banks.filter(bank=>[bank.name,bank.tag,bank.guild_id,bank.denom].some(v=>String(v??'').toLowerCase().includes(query)));
      rows.sort((left,right)=>{
        const a=left[metric],b=right[metric];
        if(a===b)return left.guild_id.localeCompare(right.guild_id,undefined,{numeric:true});
        if(a===null)return 1;
        if(b===null)return -1;
        return a>b?-1:1;
      });
      results.replaceChildren();
      if(!rows.length){status.textContent=query?'No guild banks match your search.':'No guild banks reported.';return;}
      status.textContent=query?rows.length+' of '+banks.length+' guild banks':banks.length+(banks.length===1?' guild bank':' guild banks');
      const scroll=node('div',null,'table-scroll guild-bank-comparison'),table=node('table',null,'guild-banks-table'),head=node('thead'),labels=node('tr'),body=node('tbody');
      scroll.tabIndex=0;scroll.setAttribute('role','region');scroll.setAttribute('aria-label','Guild bank comparison');
      for(const [key,name] of Object.entries({guild:'Guild / token',...sorts})){
        const th=node('th',name);th.scope='col';
        if(key===metric)th.setAttribute('aria-sort','descending');
        labels.append(th);
      }
      for(const bank of rows){
        const tr=node('tr'),name=node('th'),link=node('a',bank.name||bank.tag||bank.guild_id);
        name.scope='row';link.href='#guild/'+bank.guild_id+'/treasury';
        link.setAttribute('aria-label','Open treasury for '+link.textContent+' · '+bank.guild_id);
        link.onclick=()=>link.closest('dialog')?.close();
        name.append(link,node('small',bank.denom||bank.guild_id));
        tr.append(name);
        for(const [key,label] of Object.entries(sorts)){
          const value=bank[key],cell=node('td'),caption=node('span',label);
          caption.className='bank-metric-label';caption.setAttribute('aria-hidden','true');
          const text=value===null?'Unavailable':key==='ratio'?value.toLocaleString(undefined,{maximumSignificantDigits:8}):window.ConsoleTransferDisplayUnits(value.toString(),6);
          cell.append(caption,node('span',text));tr.append(cell);
        }
        body.append(tr);
      }
      head.append(labels);table.append(head,body);scroll.append(table);results.append(scroll);
    }

    async function load(snapshot){
      const request=++generation;refresh.disabled=true;filter.disabled=sort.disabled=true;
      status.textContent='Reading guild banks…';
      try{
        const data=snapshot??await services.guildBanks();
        if(!current()||request!==generation)return;
        if(!Array.isArray(data?.banks))throw Error('Guild bank list unavailable.');
        banks=data.banks.filter(row=>/^0-\d{1,9}$/.test(row?.guild_id)).map(row=>({
          ...row,ratio:Number.isFinite(row.ratio)&&row.ratio>=0?row.ratio:null,
          collateral:amount(row,'collateral'),supply:amount(row,'supply')
        }));
        filter.disabled=sort.disabled=false;draw();
      }catch(error){
        if(current()&&request===generation){results.replaceChildren();status.textContent='Could not read guild banks. '+String(error.message||error);}
      }finally{if(current()&&request===generation)refresh.disabled=false;}
    }
    filter.oninput=sort.onchange=draw;
    load(initial);
  };
})();
