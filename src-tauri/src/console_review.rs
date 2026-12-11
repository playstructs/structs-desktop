//! Isolated native UI acceptance runner. Entered only by a debug CLI flag.
//! No game, wallet, MCP server, background roster or automation startup.
//! Phase 6 loads the existing device key only for Guild API login; no transaction IPC is registered.
use serde_json::{json,Value};
use std::{path::PathBuf,sync::{OnceLock,Mutex,LazyLock},time::Duration};
use tauri::Manager;
use crate::mcp::{command_windows as windows,console_layouts as layouts};
static ROOT:OnceLock<PathBuf>=OnceLock::new();
static PROBES:LazyLock<Mutex<std::collections::HashMap<String,Value>>>=LazyLock::new(||Mutex::new(std::collections::HashMap::new()));
pub fn root()->Option<PathBuf>{ROOT.get().cloned()}
pub fn store_id()->Option<[u8;16]>{let id=std::fs::read_to_string(root()?.join("store-id")).ok()?;Some(*uuid::Uuid::parse_str(id.trim()).ok()?.as_bytes())}
#[tauri::command]
fn console_review_probe(window:tauri::WebviewWindow,payload:Value){if windows::is_console_label(window.label()){if let Ok(mut probes)=PROBES.lock(){probes.insert(window.label().into(),payload);}}}
async fn probe(app:&tauri::AppHandle,label:&str)->Result<Value,String>{
 let w=app.get_webview_window(label).ok_or("Probe window missing")?;
 PROBES.lock().map_err(|_|"Probe lock")?.remove(label);
 let script=r#"(async()=>{for(let i=0;i<100;i++){if(window.ConsoleServices&&document.querySelector('#workspace h1')){await window.__TAURI__.core.invoke('console_review_probe',{payload:{hash:location.hash,heading:document.querySelector('#workspace h1').textContent,layout:!!document.querySelector('.window-layouts'),saved:localStorage.getItem('structs.console.last-workspace.energy')}});return;}await new Promise(r=>setTimeout(r,100));}})()"#;
 w.eval(script).map_err(|e|e.to_string())?;
 for _ in 0..150{if let Some(value)=PROBES.lock().map_err(|_|"Probe lock")?.remove(label){return Ok(value);}tokio::time::sleep(Duration::from_millis(100)).await;}
 Err(format!("No renderer acknowledgement from {label}"))
}
fn check(value:bool,message:&str)->Result<(),String>{if value{Ok(())}else{Err(message.into())}}
async fn exercise(app:tauri::AppHandle,phase:u8)->Result<Value,String>{
 tokio::time::sleep(Duration::from_millis(700)).await;
 if phase==4{return inventory_review(&app).await;}
 if phase==5||phase==6{return treasury_review(&app).await;}
 let root_probe=probe(&app,"console").await?;check(root_probe["hash"]=="#settings/layouts","Layout route did not render")?;
 let controller=app.get_webview_window("console").ok_or("Controller missing")?;
 if phase==1{
  windows::open_console_workspace(app.clone(),"energy".into())?;windows::open_console_workspace(app.clone(),"comms".into())?;
  let energy_probe=probe(&app,"console-energy").await?;let comms_probe=probe(&app,"console-comms").await?;
  check(energy_probe["hash"]=="#energy"&&comms_probe["hash"]=="#comms","Workspace routes did not render")?;
  windows::open_console_workspace(app.clone(),"energy".into())?;check(app.webview_windows().len()==3,"Duplicate workspace window")?;
  tokio::time::sleep(Duration::from_millis(300)).await;
  let comms=app.get_webview_window("console-comms").ok_or("Comms missing")?;
  comms.eval("history.replaceState(history.state,'','#decks/saved/night-watch/section/power')").map_err(|e|e.to_string())?;
  check(probe(&app,"console-comms").await?["hash"]=="#decks/saved/night-watch/section/power","Deck focus did not reach the webview")?;
  let snapshot=layouts::console_layouts_read(app.clone(),controller.clone())?;let revision=snapshot["revision"].as_u64().ok_or("Revision missing")?;
  check(snapshot["windows"].as_array().is_some_and(|rows|rows.iter().any(|r|r["label"]=="console-comms"&&r["route"]=="decks/saved/night-watch/section/power")), "Layout lost the focused Deck section")?;
  let saved=layouts::Layout{name:"Native acceptance".into(),windows:serde_json::from_value(snapshot["windows"].clone()).map_err(|e|e.to_string())?};
  let next=layouts::console_layout_save(controller.clone(),revision,saved.clone(),None)?;
  check(layouts::console_layout_save(controller.clone(),revision,saved,None).is_err(),"Stale save accepted")?;
  let preview=layouts::console_layout_preview(controller.clone(),"Native acceptance".into(),next,"console-energy".into(),"saved".into())?;
  let mut wrong=preview.clone();wrong.displays.push_str("changed");check(layouts::console_layout_restore(app.clone(),controller.clone(),"Native acceptance".into(),next,"console-energy".into(),wrong).is_err(),"Changed display snapshot accepted")?;
  let restored=layouts::console_layout_restore(app.clone(),controller.clone(),"Native acceptance".into(),next,"console-energy".into(),preview.clone())?;
  tokio::time::sleep(Duration::from_millis(300)).await;
  let observed=app.get_webview_window("console-energy").ok_or("Energy missing")?.outer_position().map_err(|e|e.to_string())?;
  check((i64::from(observed.x)-i64::from(preview.geometry.x)).abs()<=4&&(i64::from(observed.y)-i64::from(preview.geometry.y)).abs()<=4,"Restored position differs from reviewed position")?;
  layouts::console_layout_startup(controller, next,Some("Native acceptance".into()))?;
  app.get_webview_window("console-comms").ok_or("Comms missing")?.close().map_err(|e|e.to_string())?;
  tokio::time::sleep(Duration::from_millis(200)).await;
  let flag:Value=serde_json::from_slice(&std::fs::read(root().unwrap().join("console-comms_window.json")).map_err(|e|e.to_string())?).map_err(|e|e.to_string())?;check(flag["open"]==false,"Explicit close did not clear reopen state")?;
  Ok(json!({"phase":phase,"root":root_probe,"energy":energy_probe,"comms":comms_probe,"restored":restored,"observed":{"x":observed.x,"y":observed.y},"checks":["native rendering and IPC","separate workspace routes","duplicate suppression","save and stale revision refusal","changed display refusal","actual placement","explicit close persistence"]}))
 }else if phase==2{
  check(probe(&app,"console-comms").await?["hash"]=="#decks/saved/night-watch/section/power","Startup lost the saved Deck section")?;
  check(app.webview_windows().len()==3,"Named startup did not reopen all saved windows")?;
  let snapshot=layouts::console_layouts_read(app.clone(),controller.clone())?;check(snapshot["startup_report"]["rows"].as_array().is_some_and(|rows|rows.len()==3&&rows.iter().all(|r|r["state"].as_str().is_some_and(|s|s.starts_with("Restored")))),"Startup report incomplete")?;
  layouts::console_layout_startup(controller,snapshot["revision"].as_u64().ok_or("Revision missing")?,None)?;
  app.get_webview_window("console-comms").ok_or("Comms missing")?.close().map_err(|e|e.to_string())?;
  app.get_webview_window("console-energy").ok_or("Energy missing")?.eval("location.hash='#energy/production'").map_err(|e|e.to_string())?;
  tokio::time::sleep(Duration::from_millis(500)).await;let energy=probe(&app,"console-energy").await?;check(energy["saved"]=="#energy/production","Workspace memory did not update")?;
  Ok(json!({"phase":phase,"startup_report":snapshot["startup_report"],"energy":energy,"checks":["named startup overrides previous close","startup report","switch back to last session","separate workspace memory"]}))
 }else{
  check(app.get_webview_window("console-comms").is_none(),"Explicitly closed Comms reopened")?;check(app.webview_windows().len()==2,"Last-session window count differs")?;
  let energy=probe(&app,"console-energy").await?;check(energy["hash"]=="#energy/production","Last workspace not restored after restart")?;
  Ok(json!({"phase":phase,"energy":energy,"checks":["last-session reopening","explicit-close exclusion","persisted WebKit workspace memory"]}))
 }
}
async fn inventory_review(app:&tauri::AppHandle)->Result<Value,String>{
 let window=app.get_webview_window("console").ok_or("Review window missing")?;
 let script=r#"(async()=>{try{
  for(let i=0;i<100&&!window.ConsolePlayerInventory;i++)await new Promise(r=>setTimeout(r,100));
  const host=document.querySelector('#workspace'),node=(tag,text,cls)=>{const n=document.createElement(tag);if(text!=null)n.textContent=text;if(cls)n.className=cls;return n;},button=(text,fn)=>{const b=node('button',text);b.onclick=fn;return b;};
  let observed=null;const services={playerDetail:async player=>{if(player!=='1-271')throw Error('Unexpected review player');observed=await ConsoleServices.playerDetail(player);return observed;}};
  host.replaceChildren(node('h1','Player inventory review'));const body=node('section');host.append(body);ConsolePlayerInventory({host:body,player:'1-271',services,node,button,current:()=>true});
  for(let i=0;i<600;i++){if(observed&&body.querySelector('input')&&!body.querySelector('input').disabled)break;if(body.textContent.includes('Inventory unavailable.'))throw Error(body.textContent);await new Promise(r=>setTimeout(r,100));}
  if(!observed||observed.player_id!=='1-271'||observed.structs_available!==true)throw Error('Native inventory coverage missing');
  const before=[...body.querySelectorAll('li a')].map(a=>a.textContent),last=observed.struct_ids.at(-1);if(last){const input=body.querySelector('input');input.value=last;input.dispatchEvent(new Event('input'));if(![...body.querySelectorAll('li a')].some(a=>a.textContent===last&&a.hash==='#lab/lookup/object/'+last))throw Error('Exact Struct handoff missing');}
  await __TAURI__.core.invoke('console_review_probe',{payload:{ok:true,player:observed.player_id,coverage:observed.structs_available,count:observed.struct_count,rendered:before.length,expected:Math.min(50,new Set(observed.struct_ids).size),filter:last||null,overflow:document.documentElement.scrollWidth>innerWidth}});
 }catch(error){await __TAURI__.core.invoke('console_review_probe',{payload:{ok:false,error:String(error.message||error)}});}})()"#;
 window.eval(script).map_err(|e|e.to_string())?;
 for _ in 0..750{if let Some(value)=PROBES.lock().map_err(|_|"Probe lock")?.remove("console"){
   check(value["ok"]==true,&format!("Native inventory review failed: {value}"))?;
   check(value["rendered"]==value["expected"],"Inventory page length differs from native result")?;
   check(value["overflow"]==false,"Inventory overflows window")?;return Ok(value);
  }tokio::time::sleep(Duration::from_millis(100)).await;}
 Err("Native inventory review timed out".into())
}
async fn treasury_review(app:&tauri::AppHandle)->Result<Value,String>{
 let window=app.get_webview_window("console").ok_or("Review window missing")?;
 let script=r#"(async()=>{try{
  for(let i=0;i<100&&!window.ConsoleGuildTreasury;i++)await new Promise(r=>setTimeout(r,100));
  const node=(tag,text,cls)=>{const n=document.createElement(tag);if(text!=null)n.textContent=text;if(cls)n.className=cls;return n;},button=(text,fn)=>{const b=node('button',text);b.onclick=fn;return b;};
  const banks=await ConsoleServices.guildBanks(),history=await ConsoleServices.guildBankHistory('0-1'),bank=banks.banks?.find(b=>b.guild_id==='0-1');
  if(!bank||typeof bank.collateral_exact!=='string'||typeof bank.supply_exact!=='string')throw Error('Exact native bank amounts missing');
  if(history.guild_id!=='0-1'||!Array.isArray(history.series))throw Error('Native history mismatch');
  const host=document.querySelector('#workspace');host.replaceChildren();
  const unavailable=async()=>{throw Error('Account actions excluded from isolated review');};
  ConsoleGuildTreasury({host,guild:{guild_id:'0-1',me:{}},services:{guildBanks:async()=>banks,guildBankHistory:async()=>history,transferStores:unavailable,chartSeries:unavailable},node,button,inspect:()=>{},facts:()=>{},current:()=>true});
  for(let i=0;i<100&&!host.querySelector('tbody');i++)await new Promise(r=>setTimeout(r,100));
  const format=value=>value==null?'Unavailable':(String(value).startsWith('-')?'-':'')+ConsoleTransferDisplayUnits(String(value).replace(/^-/,''),6);
  const readings=[...host.querySelectorAll('.treasury-readings dd')].map(n=>n.textContent);
  if(readings[2]!==format(bank.collateral_exact)||readings[3]!==format(bank.supply_exact))throw Error('Rendered bank amounts differ from native exact fields');
  const rows=[...host.querySelectorAll('tbody tr')],expected=[...history.series].reverse();
  if(rows.length!==expected.length)throw Error('Rendered ledger row count differs');
  for(let i=0;i<rows.length;i++){const cells=rows[i].querySelectorAll('td');for(const [column,key] of [[1,'minted_exact'],[2,'burned_exact'],[3,'supply_exact']]){if(cells[column].textContent!==format(expected[i][key]))throw Error('Rendered ledger amount differs: '+key);}}
  await __TAURI__.core.invoke('console_review_probe',{payload:{ok:true,guild:'0-1',collateral:bank.collateral_exact,supply:bank.supply_exact,historyRows:rows.length,overflow:document.documentElement.scrollWidth>innerWidth,accountActions:false}});
 }catch(error){await __TAURI__.core.invoke('console_review_probe',{payload:{ok:false,error:String(error.message||error)}});}})()"#;
 window.eval(script).map_err(|e|e.to_string())?;
 for _ in 0..1200{if let Some(value)=PROBES.lock().map_err(|_|"Probe lock")?.remove("console"){
  check(value["ok"]==true,&format!("Native Treasury review failed: {value}"))?;
  check(value["overflow"]==false,"Treasury overflows window")?;return Ok(value);
 }tokio::time::sleep(Duration::from_millis(100)).await;}
 Err("Native Treasury review timed out".into())
}
#[cfg(debug_assertions)]
pub fn run(directory:PathBuf,phase:u8){
 let temp=std::env::temp_dir().canonicalize().expect("Temp directory");std::fs::create_dir_all(&directory).expect("Review directory");let directory=directory.canonicalize().expect("Review directory");
 assert!(directory.parent()==Some(temp.as_path())&&directory.file_name().is_some_and(|n|n.to_string_lossy().starts_with("structs-console-review-")),"Review directory must be a dedicated temp directory");assert!((1..=6).contains(&phase));
 let id_path=directory.join("store-id");if !id_path.exists(){std::fs::write(&id_path,uuid::Uuid::new_v4().to_string()).expect("Review store id");}let id=std::fs::read_to_string(&id_path).expect("Review store id");ROOT.set(directory.clone()).expect("Review initialized once");
 let mut context=crate::app_context();context.config_mut().identifier=format!("app.structs.console-review.{}",id.trim());context.config_mut().app.windows.clear();
 let filename=directory.join("window-state.json").to_string_lossy().to_string();let result_dir=directory.clone();
 tauri::Builder::default().plugin(tauri_plugin_window_state::Builder::default().with_filename(filename).with_state_flags(tauri_plugin_window_state::StateFlags::SIZE|tauri_plugin_window_state::StateFlags::POSITION|tauri_plugin_window_state::StateFlags::MAXIMIZED).build())
 .invoke_handler(tauri::generate_handler![console_review_probe,windows::open_console_window,windows::open_console_workspace,layouts::console_layouts_read,layouts::console_layout_save,layouts::console_layout_restore,layouts::console_layout_preview,layouts::console_layout_startup,crate::mcp::tools::board_pages::mcp_player_detail,crate::mcp::terminal::terminal_guild_banks,crate::mcp::terminal::terminal_guild_bank_history])
 .setup(move|app|{if phase==6{crate::mcp::native_signer::init();}let handle=app.handle().clone();if phase==1||phase>=4{windows::open_console_window(handle.clone(),Some("settings/layouts".into()))?;}else if !layouts::restore_startup(&handle){windows::reopen_console_if_persisted(&handle);}
  let output=result_dir.join(format!("phase-{phase}.json"));tauri::async_runtime::spawn(async move{let result=match exercise(handle.clone(),phase).await{Ok(value)=>json!({"ok":true,"result":value}),Err(error)=>json!({"ok":false,"error":error})};let _=std::fs::write(output,serde_json::to_vec_pretty(&result).unwrap());windows::note_console_quitting();handle.exit(if result["ok"]==true{0}else{1});});Ok(())})
 .build(context).expect("Build isolated Console review").run(|_,event|{if matches!(event,tauri::RunEvent::ExitRequested{..}){windows::note_console_quitting();}});
}
