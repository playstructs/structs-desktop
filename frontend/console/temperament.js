/* Typed controls for native temperament values. Percentages are display units only. */
window.ConsoleTemperament = function ({node,draft}) {
  const root=node('section',null,'temperament-editor');root.append(node('h3','Temperament'));
  if(!draft.temperament || !draft.limits){root.append(node('p','Temperament settings were not returned. Existing settings will be preserved.','muted'));return root;}
  const t=draft.temperament,l=draft.limits;
  const grid=node('div',null,'temperament-grid');root.append(grid);
  const controls={};
  function field(parent,labelText,object,key,{min=0,max,step='any',scale=1,hint=''}) {
    const label=node('label',labelText),input=node('input');input.type='number';input.min=min;input.step=step;input.required=true;if(max!=null)input.max=max;
    input.value=object[key]==null?'':object[key]*scale;input.dataset.field=key;controls[key]=input;
    input.oninput=()=>{object[key]=input.value===''?null:Number(input.value)/scale;validate();};label.append(input);if(hint)label.append(node('small',hint));parent.append(label);return input;
  }
  field(grid,'Choice variation',t,'temperature',{hint:'0 always picks the highest-ranked option. Higher values allow more variation.'});
  field(grid,'Mistake chance (%)',t,'mistake_rate',{scale:100,hint:'Chance of choosing a worse legal option instead of following its ranking.'});
  field(grid,'Minimum delay (ms)',t,'hesitate_min_ms',{step:1,max:Number.MAX_SAFE_INTEGER});
  field(grid,'Maximum delay (ms)',t,'hesitate_max_ms',{step:1,max:Number.MAX_SAFE_INTEGER,hint:'A maximum of 0 uses the minimum delay.'});
  const limits=node('details');limits.append(node('summary','Allowed ranges for this Behaviour'));const ranges=node('div',null,'temperament-grid');limits.append(ranges);root.append(limits);
  field(ranges,'Maximum choice variation',l,'temperature_max',{max:100});
  field(ranges,'Maximum mistake chance (%)',l,'mistake_rate_max',{max:100,scale:100});
  const notice=node('p');notice.setAttribute('role','status');root.append(notice);
  function validate() {
    controls.temperature.max=l.temperature_max==null?'':l.temperature_max;
    controls.mistake_rate.max=l.mistake_rate_max==null?'':l.mistake_rate_max*100;
    const reversed=t.hesitate_max_ms!==0 && t.hesitate_min_ms!=null && t.hesitate_max_ms!=null && t.hesitate_min_ms>t.hesitate_max_ms;
    controls.hesitate_max_ms.setCustomValidity(reversed?'Maximum delay must be at least the minimum delay, or 0.':'');
    if(!controls.temperature_max.validity.valid || !controls.mistake_rate_max.validity.valid)limits.open=true;
    const invalid=Object.values(controls).some(input=>!input.validity.valid);root.dataset.invalid=String(invalid);
    notice.textContent=reversed?'Maximum delay must be at least the minimum delay, or 0.':invalid?'Keep each value within its allowed range.':'';
  }
  validate();return root;
};
