(function(){
  'use strict';
  const fields={alpha:'Alpha (α)',ore:'Held ore (g)',charge:'Charge'};
  const hasBound=n=>Number.isSafeInteger(n)&&n>=0;
  function valid(ranges){
    if(ranges==null)return true;
    return typeof ranges==='object'&&!Array.isArray(ranges)&&Object.entries(ranges).every(([key,bounds])=>
      Object.hasOwn(fields,key)&&bounds&&Object.keys(bounds).length>0&&
      Object.entries(bounds).every(([edge,n])=>(edge==='min'||edge==='max')&&hasBound(n))&&
      (bounds.min==null||bounds.max==null||bounds.min<=bounds.max));
  }
  function display(key,n){
    if(n==null)return '';
    if(key!=='alpha')return String(n);
    const digits=String(n).padStart(7,'0');
    return (digits.slice(0,-6)+'.'+digits.slice(-6)).replace(/0+$/,'').replace(/\.$/,'');
  }
  function parse(key,text){
    if(!text)return undefined;
    const digits=key==='alpha'?/^(?:\d+(?:\.\d{0,6})?|\.\d{1,6})$/:/^\d+$/;
    if(!digits.test(text))return null;
    const [whole,fraction='']=text.split('.');
    const raw=Number(key==='alpha'?(whole||'0')+fraction.padEnd(6,'0'):whole);
    return hasBound(raw)?raw:null;
  }
  function editor({host,node,button,ranges,onApply}){
    const panel=node('details',null,'roster-ranges'),summary=node('summary'),form=node('form');
    const grid=node('div',null,'roster-range-grid'),inputs={};
    grid.append(node('span'),node('span','Minimum'),node('span','Maximum'));
    for(const [key,title] of Object.entries(fields)){
      grid.append(node('span',title));inputs[key]={};
      for(const edge of ['min','max']){
        const input=node('input');
        input.type='text';input.inputMode=key==='alpha'?'decimal':'numeric';input.maxLength=32;
        input.setAttribute('aria-label',(edge==='min'?'Minimum ':'Maximum ')+title);
        inputs[key][edge]=input;grid.append(input);
      }
    }
    const feedback=node('p');feedback.setAttribute('role','status');
    const actions=node('div',null,'actions'),apply=node('button','Apply ranges');
    apply.type='submit';
    const clear=button('Clear ranges',()=>{sync({});onApply({});summary.focus();});
    function sync(active){
      const descriptions=[];
      for(const [key,title] of Object.entries(fields)){
        const min=display(key,active[key]?.min),max=display(key,active[key]?.max);
        inputs[key].min.value=min;inputs[key].max.value=max;
        if(min||max)descriptions.push(title+' '+(min&&max?min+'–'+max:min?'≥ '+min:'≤ '+max));
      }
      summary.textContent=['Resource filters',...descriptions].join(' · ');
      feedback.textContent='';clear.disabled=!descriptions.length;
    }
    form.oninput=()=>{clear.disabled=false;feedback.textContent='';};
    form.onsubmit=event=>{
      event.preventDefault();
      const active={};
      for(const [key,title] of Object.entries(fields)){
        const bounds={};
        for(const edge of ['min','max']){
          const input=inputs[key][edge],value=parse(key,input.value.trim());
          if(value===null){
            feedback.textContent=title+(key==='alpha'?' needs a nonnegative amount with up to six decimal places.':' needs a nonnegative whole number.');
            input.focus();return;
          }
          if(value!==undefined)bounds[edge]=value;
        }
        if(bounds.min>bounds.max){feedback.textContent=title+' maximum must be at least the minimum.';inputs[key].max.focus();return;}
        if(Object.keys(bounds).length)active[key]=bounds;
      }
      sync(active);onApply(active);panel.open=false;summary.focus();
    };
    actions.append(apply,clear);form.append(grid,feedback,actions);panel.append(summary,form);host.append(panel);sync(ranges);return sync;
  }
  window.ConsoleRosterRanges={valid,editor};
})();
