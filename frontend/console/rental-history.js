(function(){
  'use strict';
  window.ConsoleRentalHistory=({player,services,node,button,current})=>{
    const details=node('details',null,'rental-history'),summary=node('summary','Past rentals');
    const status=node('p'),content=node('div');status.setAttribute('role','status');
    details.append(summary,status,content);
    let loaded=false,busy=false;
    const visible=()=>current()&&details.isConnected;
    function format(value){
      return typeof value==='string'&&/^\d+$/.test(value)?BigInt(value).toLocaleString():'Unavailable';
    }
    async function load(){
      if(busy||!visible())return;
      busy=true;content.replaceChildren();status.textContent='Reading past rentals…';
      try{
        const data=await services.rentalHistory(player);
        if(!visible())return;
        if(data?.player!==player||!Array.isArray(data.rentals)||typeof data.height!=='string'||!/^\d+$/.test(data.height))
          throw Error('The rental history could not be verified.');
        const rows=data.rentals;
        loaded=true;
        status.textContent=(rows.length?rows.length.toLocaleString()+(rows.length===1?' past rental':' past rentals'):'No past rentals recorded')+
          ' for '+player+' · Guild index at block '+format(data.height)+'.';
        const refresh=button('Refresh history',load);
        if(!rows.length){content.append(refresh);return;}
        const scroll=node('div',null,'table-scroll'),table=node('table'),head=node('thead'),labels=node('tr'),body=node('tbody');
        table.setAttribute('aria-label','Past energy rentals for '+player);
        scroll.tabIndex=0;scroll.setAttribute('role','region');scroll.setAttribute('aria-label','Rental records');
        for(const label of ['Agreement','Capacity','Blocks','Provider']){
          const th=node('th',label);th.scope='col';labels.append(th);
        }
        head.append(labels);table.append(head,body);scroll.append(table);content.append(scroll);
        const size=25,pager=node('div',null,'actions'),range=node('span');range.setAttribute('role','status');
        let page=0;
        const previous=button('Previous',()=>{page--;draw();if(previous.disabled)next.focus();});
        const next=button('Next',()=>{page++;draw();if(next.disabled)previous.focus();});
        pager.append(previous,range,next);if(rows.length>size)content.append(pager);content.append(refresh);
        function draw(){
          const first=page*size,last=Math.min(first+size,rows.length);body.replaceChildren();
          for(const rental of rows.slice(first,last)){
            const row=node('tr'),id=node('th',rental.id);id.scope='row';id.append(node('small','Allocation '+(rental.allocation||'unavailable')));row.append(id);
            const mw=format(rental.capacity),amount=node('td',mw==='Unavailable'?mw:
              BigInt(rental.capacity)<=BigInt(Number.MAX_SAFE_INTEGER)?window.ConsolePower(rental.capacity):mw+' mW');
            if(mw!=='Unavailable')amount.title=mw+' mW';
            const term=node('td',format(rental.start)+' – '+format(rental.end));
            row.append(amount,term,node('td',rental.provider||'Unavailable'));
            body.append(row);
          }
          range.textContent=(first+1)+'–'+last+' of '+rows.length;
          previous.disabled=page===0;next.disabled=last===rows.length;
        }
        draw();
      }catch(error){
        if(visible()){status.textContent='Rental history unavailable. '+String(error.message||error);content.replaceChildren(button('Retry rental history',load));}
      }finally{busy=false;}
    }
    details.ontoggle=()=>{if(details.open&&!loaded)load();};
    return details;
  };
})();
