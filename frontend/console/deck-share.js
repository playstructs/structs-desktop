/* Sharing review is a new Console view; publication uses the native Deck service. */
(function(){
 'use strict';
 window.ConsoleDeckShare=({name,services,node,button,inspect,facts})=>inspect('Share deck',async(body,current)=>{
  body.append(node('p','Reading saved content and destinations…'));
  try {const [layout,rooms,account]=await Promise.all([services.deck(name),services.deckRooms(),services.armada(true)]);if(!current())return;
   if(!layout.cards.length)throw Error('Add a section before sharing this deck.');if(layout.seat)throw Error('Share the original deck from its owner’s account.');const operator=account.primary?.player_id;if(!operator)throw Error('Account unavailable.');
   body.replaceChildren();const form=node('form',null,'deck-editor'),toLabel=node('label','Send to'),destination=node('select');let direct=node('option','Direct to a player');direct.value='direct';destination.append(direct);for(const room of rooms.rooms || [])if(room.kind==='guild'){const option=node('option',room.label || room.room);option.value=room.room;destination.append(option);}toLabel.append(destination);
   const playerLabel=node('label','Player ID'),player=node('input');player.placeholder='1-42';player.pattern='1-[0-9]+';player.required=true;playerLabel.append(player);
   const seatLabel=node('label','Read data as'),seat=node('select');for(const [value,label] of [['opener','The person opening the deck'],['owner','My account · '+operator]]){const o=node('option',label);o.value=value;seat.append(o);}seatLabel.append(seat);
   const holdLabel=node('label',null,'check-label'),hold=node('input');hold.type='checkbox';hold.disabled=true;holdLabel.append(hold,document.createTextNode(' Allow this player to hold my Orders'));
   const sync=()=>{playerLabel.hidden=destination.value!=='direct';player.required=!playerLabel.hidden;hold.disabled=seat.value!=='owner'||destination.value!=='direct';if(hold.disabled)hold.checked=false;};destination.onchange=seat.onchange=sync;
   form.append(toLabel,playerLabel,seatLabel,holdLabel,node('p','Sharing publishes a saved snapshot of the sections and their settings. Explicit player or object references remain attached to those subjects.'));
   const review=button('Review share',()=>{});review.type='submit';form.append(review);body.append(form);
   form.onsubmit=e=>{e.preventDefault();const to=destination.value==='direct'?player.value.trim():destination.value;if(!to)return;if(to===operator){player.setCustomValidity('Choose another player.');player.reportValidity();player.oninput=()=>player.setCustomValidity('');return;}
    const plan={name,layout,operator,to,seat:seat.value,can_hold:hold.checked};form.hidden=true;const result=node('section');body.append(result);facts(result,[['Deck',layout.title || name],['Send to',destination.value==='direct'?to:destination.selectedOptions[0].textContent],['Read data as',plan.seat==='owner'?operator:'Recipient'],['Orders permission',plan.can_hold?'May hold your Orders':'No control granted'],['Sections',layout.cards.length]]);
    const content=node('details');content.append(node('summary','Shared sections and settings'));const raw=node('pre');raw.textContent=JSON.stringify(layout.cards,null,2);content.append(raw);result.append(content);
    const status=node('p');status.setAttribute('role','status');let attempted=false;const back=button('Back',()=>{result.remove();form.hidden=false;}),send=button('Publish and send deck',async()=>{if(attempted)return;attempted=true;send.disabled=back.disabled=true;status.textContent='Publishing…';try{const value=await services.shareDeck(plan);if(!current())return;status.textContent='Published DECK '+value.code+' to '+(value.grantee_name || value.room_label || to)+'.';const code=node('input');code.readOnly=true;code.value='DECK '+value.code;code.setAttribute('aria-label','Shared deck code');result.append(code);}catch(error){if(current())status.textContent='Publication could not be confirmed. '+String(error.message || error)+' Check shared codes and Comms before trying again.';}});send.className='primary';result.append(back,send,status);
   };
  }catch(error){if(current())body.replaceChildren(node('p',String(error.message || error)));}
 });
})();
