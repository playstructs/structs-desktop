/* Compose a native Matrix ping in the current room. */
window.ConsoleObjectMessage = function ({node,button,services,inspect,network,room,current,initialId,initialKind,initialNote,relatedIds,comparison,onPosted,threadRoot,threadExcerpt}) {
  const kinds = {need_power:'Need power', raid_warning:'Raid warning', cluster_call:'Cluster call', target:'Target', status:'Status'};
  const types = {0:'guild',1:'player',2:'planet',3:'reactor',4:'substation',5:'struct',6:'allocation',9:'fleet',10:'provider',11:'agreement'};
  inspect(comparison?'Share attempt comparison':'Share game objects', (body,visible) => {
    const active = () => visible() && current();
    const kind=node('select'), ids=node('input'), note=node('textarea');
    for(const [value,text] of Object.entries(kinds)){
      const option=node('option',text);option.value=value;kind.append(option);
    }
    if(initialId){ids.value=initialId;kind.value=Object.hasOwn(kinds,initialKind)?initialKind:'status';}
    if(comparison){kind.value='status';kind.disabled=true;ids.value=[initialId,...(relatedIds||[])].join(' ');ids.readOnly=true;}
    ids.placeholder='4-7';note.rows=2;note.maxLength=280;note.value=initialNote||'';
    const field=(text,input)=>{const label=node('label',text);label.append(input);return label;};
    const address=room.canonical_alias||room.room_id;
    const destination=room.name||address;
    const heading=node('div',null,'object-message-destination');
    const recipient=node('p',(threadRoot?'Thread in ':'To ')+destination);
    if(address!==destination)recipient.append(document.createTextNode(' · '+address));
    heading.append(recipient,node('p','Posting as '+network.user_id,'muted'));
    if(threadRoot){
      const original=node('blockquote',threadExcerpt||threadRoot);original.title=threadRoot;
      heading.append(original);
    }
    const form=node('form',null,'object-message-form');
    const idLabel=field(kind.value==='status'?'Object IDs (up to four)':'Object ID',ids);
    const related=node('input'),relatedField=field('Related object IDs (optional, up to four)',related);
    const splitIds=text=>text.trim().split(/[\s,]+/).filter(Boolean);
    if(Array.isArray(relatedIds)){
      if(kind.value==='status')ids.value=[...new Set([initialId,...relatedIds].filter(Boolean))].join(' ');
      else related.value=relatedIds.join(' ');
    }
    relatedField.hidden=kind.value==='status';
    kind.onchange=()=>{
      const statusMessage=kind.value==='status';
      const allIds=[...new Set([...splitIds(ids.value),...splitIds(related.value)])];
      ids.value=statusMessage?allIds.join(' '):allIds[0]||'';
      related.value=statusMessage?'':allIds.slice(1).join(' ');
      relatedField.hidden=statusMessage;idLabel.firstChild.textContent=statusMessage?'Object IDs (up to four)':'Object ID';
    };
    const status=node('p');status.setAttribute('role','status');
    const review=button('Review message',()=>{});review.type='submit';
    if(comparison)form.append(node('p','Recorded attempts · '+ids.value.split(' ').join(', ')));
    else form.append(field('Message type',kind),idLabel,relatedField);
    form.append(field('Note (optional)',note),review);
    function edit(){body.replaceChildren(heading,form,status);status.textContent='';}
    form.onsubmit=event=>{
      event.preventDefault();if(!active())return;
      const selected=kind.value;
      const tokens=[...new Set(splitIds(ids.value))];
      if(!tokens.length || tokens.length>(selected==='status'?4:1)){
        status.textContent=selected==='status'?'Enter one to four object IDs.':'Enter one object ID.';return;
      }
      const extra=selected!=='status'?[...new Set(related.value.trim().split(/[\s,]+/).filter(id=>id&&!tokens.includes(id)))]:[];
      if(extra.length>4){status.textContent='Enter up to four related object IDs.';return;}
      const refs=[];
      for(const id of [...tokens,...extra]){
        const match=/^(0|1|2|3|4|5|6|9|10|11)-\d{1,9}$/.exec(id);
        if(!match){status.textContent='Unsupported object ID: '+id;return;}
        refs.push({id,kind:types[match[1]]});
      }
      const ping={kind:selected,subject:selected==='status'?null:refs[0],refs:selected==='status'?refs:refs.slice(1),note:note.value.trim()};
      if(comparison){
        if(!window.StructsAttemptComparison?.valid(comparison,tokens)){status.textContent='The selected objects do not match the recorded attempts.';return;}
        ping.comparison=comparison;
      }
      const preview=window.ConsoleObjectSummary({node,button,services,ping,current:active});
      const back=button('Edit message',edit);
      const send=button(threadRoot?'Post to thread':'Post to '+destination,async()=>{
        if(send.disabled || !active())return;
        send.disabled=true;back.disabled=true;status.textContent='Posting…';
        try{
          await services.postObjectMessage({network,room,ping,current:active,threadRoot});
          if(active())body.replaceChildren(heading,node('p',threadRoot?'Posted to the thread in '+destination+'.':'Posted to '+destination+'.'));
          if(onPosted && tokens.includes(initialId)){
            try{onPosted();}catch{if(active())body.append(node('p','The staged reference could not be cleared.'));}
          }
        }catch(error){if(active()){
          status.textContent=String(error.message||error);
          if(error.beforePost){send.disabled=false;back.disabled=false;}
          else status.append(document.createTextNode(' Check the conversation before posting again.'));
        }}
      },'primary');
      const actions=node('div',null,'actions');actions.append(back,send);
      status.textContent='';body.replaceChildren(heading,preview,actions,status);
    };
    edit();
  });
};
