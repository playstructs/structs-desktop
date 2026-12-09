/* Live guest/watcher chrome over the existing RemoteHost and Matrix relay. */
(function(){
 'use strict';
 window.ConsoleSimulatorLive=({node,button,context,onExit})=>{
  const ctx=Object.freeze({...context}),config=window.StructsSimCode.decode(ctx.battle);
  if(!config||!['guest','watch'].includes(ctx.role)||![2000,4000,6000].includes(ctx.block_ms)||!ctx.host?.startsWith('@')||!ctx.match_room?.startsWith('!'))throw Error('Invalid live battle context.');
  const root=node('main',null,'simulator-battle'),header=node('header',null,'workspace-header'),status=node('p'),notice=node('p'),review=node('section'),frame=node('iframe'),outcome=node('section');status.setAttribute('role','status');notice.setAttribute('role','status');frame.className='simulator-board';frame.title=ctx.role==='watch'?'Watch live Structs battle':'Live Structs battle';
  let remote=null,disposed=false,unlisten=null,timer=null,phase='lobby',connected=false,ready=false,hostReady=false,busy=false,seq=0;
  const sid=Math.random().toString(36).slice(2),seen=new Set(),tickSeq=new Map();
  const invoke=(cmd,args)=>window.__TAURI__.core.invoke(cmd,args);
  async function send(data){if(disposed)return;try{await invoke('matrix_sim_live_send',{guildId:ctx.guild_id,roomId:ctx.match_room,frame:{v:1,...data,sid,seq:++seq}});}catch(error){if(!disposed)notice.textContent='Not sent. '+String(error.message||error);throw error;}}
  const readyButton=button('Ready',async()=>{if(!connected||busy||phase!=='lobby'||ctx.role!=='guest')return;busy=true;render();try{await send({kind:'ready',ready:!ready});if(!disposed)ready=!ready;}catch{}finally{busy=false;render();}});
  const leave=button('Leave battle',()=>{review.replaceChildren(node('p',phase==='battle'&&ctx.role==='guest'?'Leave this battle? This counts as a forfeit.':'Leave this live battle?'),button('Leave now',async()=>{if(busy)return;busy=true;render();try{if(ctx.role==='guest')await send({kind:'leave',forfeit:phase==='battle'});}catch{}finally{dispose();root.remove();onExit();}}),button('Stay',()=>review.replaceChildren()));});
  const actions=node('div',null,'actions');actions.append(readyButton,leave);header.append(node('h1',ctx.role==='watch'?'Watch battle':'Live battle'),actions);root.append(header,node('p',(ctx.host_name||ctx.host)+' · '+ctx.block_ms/1000+' seconds per block'),status,notice,review,frame,outcome);document.body.append(root);
  function render(){if(disposed)return;readyButton.hidden=ctx.role==='watch'||phase!=='lobby';readyButton.disabled=busy||!connected;readyButton.textContent=ready?'Not ready':'Ready';readyButton.setAttribute('aria-pressed',String(ready));leave.disabled=busy;status.textContent=phase==='lobby'?(hostReady?'Host ready':'Waiting for host')+(ready?' · You are ready':''):phase==='over'?'Battle finished':remote?.lag(ctx.block_ms)>=5?'Host not answering':remote?.lag(ctx.block_ms)>=2?'Waiting for the next block':'Block '+(remote?.chain.height??'—');}
  function finish(){phase='over';outcome.replaceChildren();const s=remote.summary();outcome.append(node('h2',s.finished?.winner==='draw'?'Draw':ctx.role==='watch'?(s.finished?.winner==='you'?'Host wins':'Guest wins'):(s.finished?.winner==='you'?'Victory':'Defeat')));outcome.append(node('p','Reported by the host · '+Math.round(s.elapsedMs/1000)+' seconds'));const list=node('dl',null,'facts');for(const [id,label] of [['1-1',ctx.role==='watch'?'Host':'You'],['1-2',ctx.role==='watch'?'Guest':'Host']]){list.append(node('dt',label),node('dd',(s.standing?.[id]??'—')+' standing · '+(s.lost[id]??'—')+' lost'));}outcome.append(list);render();}
  function receive(event){if(disposed)return;const p=event.payload||event;if(p.room_id!==ctx.match_room||p.sender!==ctx.host)return;const f=p.frame||{};
   if(typeof f.sid==='string'&&Number.isSafeInteger(f.seq)){const key=f.sid+':'+f.seq;if(seen.has(key))return;seen.add(key);if(seen.size>2048)seen.delete(seen.values().next().value);if(f.kind==='tick'){const last=tickSeq.get(f.sid)||0;if(f.seq<last)return;tickSeq.set(f.sid,f.seq);if(tickSeq.size>64)tickSeq.delete(tickSeq.keys().next().value);}}
   if(f.kind==='ready'&&phase==='lobby')hostReady=f.ready!==false;
   else if(f.kind==='start'&&phase==='lobby'){if(f.battle!==ctx.battle)return;phase='battle';}
   else if(f.kind==='tick'&&phase!=='over'){phase='battle';remote.tick(f);}
   else if(f.kind==='end'&&phase!=='over'){remote.end(f);finish();}
   else if(f.kind==='leave'){if(phase==='lobby'){phase='over';notice.textContent='The host left before the battle began.';}else if(phase!=='over'){remote.end({winner:ctx.role==='guest'?'guest':'draw',gone:true});finish();}}
   render();
  }
  function dispose(){if(disposed)return;disposed=true;clearInterval(timer);unlisten?.();remote?.destroy();frame.src='about:blank';window.removeEventListener('pagehide',dispose);if(ctx.match_room!==ctx.room_id)invoke('matrix_sim_live_close',{guildId:ctx.guild_id,roomId:ctx.match_room}).catch(()=>{});}
  async function connect(){try{const chain=window.SimulatorSetup.chainFrom(config),probe=new window.SimulatorHost({chain,you:{id:'1-1',name:ctx.host_name||'Host'},cpu:{id:'1-2',name:'Guest'},label:'probe',frame:()=>null});const initial=probe.snapshot();probe.destroy();const types={};window.SimulatorTypes.types.forEach(t=>types[t.id]=window.SimulatorHost.spectatorType(t));remote=new window.SimLive.RemoteHost({frame:()=>frame.contentWindow,label:'sim',role:ctx.role,initial,types,players:{host:{name:ctx.host_name||'Host',pfp:ctx.host_pfp},guest:{name:ctx.role==='guest'?'You':'Guest'}},send:f=>send(f).catch(()=>{}),onChange:render});
   const stop=await window.__TAURI__.event.listen('matrix::sim',receive);if(disposed){stop();return;}unlisten=stop;connected=true;frame.src='../raidview.html?planet=2-1&label=sim&sim=1';if(ctx.role==='guest')await send({kind:'hello'});else phase='battle';timer=setInterval(()=>{render();if(ctx.role==='guest'&&phase==='battle')send({kind:'ping'}).catch(()=>{});},5000);render();
  }catch(error){if(!disposed){notice.textContent='Live battle unavailable. '+String(error.message||error);readyButton.disabled=true;}}}
  window.addEventListener('pagehide',dispose);render();connect();return {dispose};
 };
})();
