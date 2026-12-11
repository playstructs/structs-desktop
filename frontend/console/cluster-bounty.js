(function(){
 'use strict';
 window.ConsoleClusterBounty=({host,services,node,button,inspect,facts,current,room=null,operator=null})=>{
  let serial=0,query='',state='owed';
  const amount=(value,denom)=>value==null||!Number.isFinite(Number(value))?'Unavailable':(Number(value)/(denom==='ualpha'?1e6:1)).toLocaleString(undefined,{maximumFractionDigits:6})+' '+(denom==='ualpha'?'Alpha':denom || 'unknown units');
  const owed=r=>r.settled_at!=null?0:Number.isFinite(r.amount_base)&&Number.isFinite(r.paid_base)?Math.max(0,r.amount_base-r.paid_base):null;
  function inspectPayment(initial,initialCredits){
    inspect('Bounty transfer',async(body,visible)=>{
      const title=node('h3',amount(initial.amount_base,initial.denom)+' to '),ledger=node('p'),chain=node('p'),details=node('section'),work=node('section');
      if(/^1-\d{1,9}$/.test(initial.helper_player)){
        const player=node('a',initial.helper_player);player.href='#lab/lookup/object/'+initial.helper_player;
        player.onclick=()=>body.closest('dialog')?.close();title.append(player);
      }else title.append(initial.helper_player||'Unknown recipient');
      ledger.setAttribute('role','status');chain.setAttribute('role','status');
      let busy=false,updated=false,creditPage=0;
      const check=button('Check transfer',read);
      const alive=()=>current()&&visible();
      function show(payment,credits){
        details.replaceChildren();work.replaceChildren();
        facts(details,[['Contribution',payment.room_id],['Destination',payment.to],['Transaction',payment.tx],
          ['Recorded',payment.ts_ms?new Date(payment.ts_ms).toLocaleString():null]]);
        if(payment.note)details.append(node('p',payment.note));
        if(!Array.isArray(payment.parts)||!payment.parts.length)return;
        const sources=new Map(credits.filter(c=>c.room_id===payment.room_id&&c.helper_player===payment.helper_player&&c.denom===payment.denom).map(c=>[c.id,c]));
        const parts=payment.parts.filter(part=>Array.isArray(part)&&part.length===2);
        const list=node('ul',null,'bounty-parts'),pager=node('div',null,'pagination'),range=node('span');
        const previous=button('Previous credits',()=>{creditPage--;draw();(previous.disabled?next:previous).focus();});
        const next=button('Next credits',()=>{creditPage++;draw();(next.disabled?previous:next).focus();});
        pager.append(previous,range,next);pager.hidden=parts.length<=20;
        function draw(){
          creditPage=Math.max(0,Math.min(creditPage,Math.ceil(parts.length/20)-1));
          const start=creditPage*20;list.replaceChildren();
          for(const [id,value] of parts.slice(start,start+20)){
            const credit=sources.get(id),item=node('li');
            item.append(node('strong',amount(value,payment.denom)));
            if(credit){
              const subject=credit.object_id;
              if(/^\d{1,2}-\d{1,9}$/.test(subject)){
                const link=node('a',subject);link.href='#lab/lookup/object/'+subject;
                link.onclick=()=>body.closest('dialog')?.close();item.append(link);
              }
              item.append(node('span',credit.category||'Work credit'));
            }else item.append(node('span','Credit record unavailable'));
            item.append(node('small',String(id)));list.append(item);
          }
          range.textContent=(start+1)+'–'+Math.min(start+20,parts.length)+' of '+parts.length.toLocaleString();
          previous.disabled=creditPage===0;next.disabled=start+20>=parts.length;
        }
        if(parts.length){draw();work.append(node('h3','Work credits · '+parts.length.toLocaleString()),list,pager);}
      }
      let last=initial;
      async function read(){
        if(busy||!alive())return;
        busy=true;check.disabled=true;chain.textContent='';
        try{
          ledger.textContent='Checking local ledger…';
          try{
            const result=await services.clusterPaymentRecord(initial.room_id,initial.id);
            if(!alive())return;
            if(result?.room_id!==initial.room_id||result.payment_id!==initial.id||!Array.isArray(result.credits)||
                !Object.hasOwn(result,'payment'))throw Error('No matching payment reading returned.');
            const payment=result.payment;
            if(payment!==null){
              if(payment?.id!==initial.id||payment.room_id!==initial.room_id||payment.helper_player!==initial.helper_player||
                  payment.denom!==initial.denom||payment.amount_base!==initial.amount_base||!['open','paid'].includes(payment.state))
                throw Error('The payment reading does not match this transfer.');
              last=payment;show(payment,result.credits);
            }
            ledger.textContent=payment===null?'Local ledger · Payment record no longer present.':payment.state==='paid'?'Local ledger · Confirmed paid.':'Local ledger · Awaiting confirmation.';
            if(payment?.state!=='open'&&!updated){updated=true;load();}
          }catch(error){
            if(!alive())return;
            ledger.textContent='Local ledger check unavailable. '+String(error.message||error);
          }
          if(!/^[a-f0-9]{64}$/i.test(last.tx||'')){chain.textContent=last.tx?'Chain receipt unavailable · Invalid transaction hash.':'Chain receipt unavailable · No transaction hash recorded.';return;}
          chain.textContent='Checking chain receipt…';
          try{
            const receipt=await services.transactionReceipt(last.tx);
            if(!alive())return;
            if(receipt?.hash?.toUpperCase()!==last.tx.toUpperCase())throw Error('Receipt hash does not match.');
            const status=Number.isSafeInteger(receipt.code)&&receipt.code>=0?(receipt.code===0?'Succeeded':'Failed (code '+receipt.code+')'):'Outcome unavailable';
            chain.textContent='Chain receipt · '+status+(receipt.height?' · Block '+receipt.height:'')+(receipt.error?' · '+receipt.error:'');
          }catch(error){if(alive())chain.textContent='Chain receipt unavailable. '+String(error.message||error);}
        }finally{busy=false;if(alive())check.disabled=false;}
      }
      body.append(title,ledger,chain,check,details,work);show(initial,initialCredits);
      if(initial.id&&initial.room_id)await read();
      else{check.hidden=true;ledger.textContent='Local ledger · Unconfirmed transfer without a payment reference.';}
    });
  }
  async function load(){const request=++serial;host.replaceChildren(node('p','Reading bounty records…'));try{const data=await services.clusterLedger(room);if(!current()||request!==serial)return;if(!Array.isArray(data?.credits)||!Array.isArray(data.unconfirmed))throw Error('Bounty records were not returned.');if(room&&[...data.credits,...data.unconfirmed].some(r=>r.room_id!==room))throw Error('Ledger contains another room.');host.replaceChildren(node('h2','Bounty records'),button('Review settlement',()=>window.ConsoleClusterSettlement({services,node,button,inspect,facts,room,operator})));host.append(node('p','Balances use confirmed payments. Unconfirmed transfers remain separate.','muted'));
   if(data.unconfirmed.length){const pending=node('section',null,'energy-warning');pending.append(node('h3',data.unconfirmed.length+' unconfirmed transfer'+(data.unconfirmed.length===1?'':'s')));for(const p of data.unconfirmed){pending.append(button((p.helper_player || 'Unknown recipient')+' · '+amount(p.amount_base,p.denom),()=>inspectPayment(p,data.credits)));}host.append(pending);}
   const totals=new Map();let unread=0;for(const row of data.credits){const remaining=owed(row);if(remaining==null){unread++;continue;}totals.set(row.denom,(totals.get(row.denom)||0)+remaining);}const summary=node('div');facts(summary,[...totals].map(([denom,total])=>['Outstanding',amount(total,denom)]));if(unread)summary.append(node('p',unread+' credits have incomplete amounts.'));host.append(summary);
   const filters=node('div',null,'actions'),search=node('input'),select=node('select');search.type='search';search.placeholder='Player, object, room or transaction';search.setAttribute('aria-label','Find bounty records');search.value=query;for(const [value,label] of [['owed','Outstanding'],['all','All credits'],['paid','Paid']]){const o=node('option',label);o.value=value;select.append(o);}select.value=state;select.setAttribute('aria-label','Credit state');filters.append(search,select,button('Refresh bounties',load));const rowsHost=node('section');host.append(filters,rowsHost);search.oninput=()=>{query=search.value;draw();};select.onchange=()=>{state=select.value;draw();};
   function draw(){rowsHost.replaceChildren();const rows=data.credits.filter(r=>(state==='all'||state==='owed'&&(owed(r)==null||owed(r)>0)||state==='paid'&&owed(r)===0)&&[r.helper_player,r.object_id,r.room_id,r.tx_hash].join(' ').toLowerCase().includes(query.toLowerCase()));rowsHost.append(node('p',rows.length+' matching credits'));const scroll=node('div',null,'table-scroll'),table=node('table'),head=node('thead'),tr=node('tr'),tbody=node('tbody');scroll.tabIndex=0;scroll.setAttribute('role','region');scroll.setAttribute('aria-label','Bounty credits');for(const label of ['Helper','Work','Earned','Confirmed paid','Outstanding','']){const th=node('th',label);th.scope='col';tr.append(th);}head.append(tr);for(const row of rows){const tr=node('tr');for(const text of [row.helper_player,row.category+' · '+row.object_id,amount(row.amount_base,row.denom),amount(row.paid_base,row.denom),amount(owed(row),row.denom)])tr.append(node('td',text));const action=node('td');action.append(button('Inspect',()=>inspect('Credit record',body=>{facts(body,[['Helper',row.helper_player],['Object',row.object_id],['Room',row.room_id],['Difficulty',row.difficulty],['Work transaction',row.tx_hash],['Settlement transaction',row.settle_tx],['Settled',row.settled_at?new Date(row.settled_at).toLocaleString():null]]);})));tr.append(action);tbody.append(tr);}table.append(head,tbody);scroll.append(table);rowsHost.append(scroll);if(!rows.length)rowsHost.append(node('p','No credits match.'));}draw();
  }catch(error){if(current()&&request===serial)host.replaceChildren(node('p','Bounty records unavailable. '+String(error.message || error)),button('Retry bounties',load));}}
  load();
 };
})();
