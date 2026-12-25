//! Named arrangements of the new Console windows; no game or account mutations.
use serde::{Deserialize,Serialize};
use tauri::Manager;
use super::command_windows::{is_console_label,console_route,open_console_at,retired_label,retired_route,CONSOLE_LABEL,DEFAULT_ROOM};
static STARTUP_REPORT:std::sync::Mutex<Option<serde_json::Value>>=std::sync::Mutex::new(None);
static LOCK:std::sync::Mutex<()>=std::sync::Mutex::new(());
#[derive(Clone,Serialize,Deserialize,PartialEq)]
pub struct Placement {pub label:String,pub route:String,pub x:i32,pub y:i32,pub width:u32,pub height:u32,pub maximized:bool}
#[derive(Clone,Serialize,Deserialize,PartialEq)]
pub struct RestorePreview {pub display:String,pub geometry:Placement,pub displays:String}
#[derive(Serialize)]
struct Display {key:String,name:String,x:i32,y:i32,width:u32,height:u32,scale:f64}
fn displays(window:&tauri::WebviewWindow)->Result<Vec<Display>,String>{
 let mut monitors=window.available_monitors().map_err(|e|e.to_string())?;
 if let Some(primary)=window.primary_monitor().map_err(|e|e.to_string())?{if let Some(i)=monitors.iter().position(|m|m.position()==primary.position()){monitors.swap(0,i);}}
 Ok(monitors.iter().enumerate().map(|(i,m)|{let a=m.work_area();Display{key:format!("{}:{}:{}:{}:{}",a.position.x,a.position.y,a.size.width,a.size.height,m.scale_factor()),name:m.name().cloned().unwrap_or_else(||format!("Display {}",i+1)),x:a.position.x,y:a.position.y,width:a.size.width,height:a.size.height,scale:m.scale_factor()}}).collect())
}
fn plan(window:&tauri::WebviewWindow,p:&Placement,display:&str)->Result<RestorePreview,String>{
 use super::window_placement::{Rect,recover};let monitors=displays(window)?;if monitors.is_empty(){return Err("Display information unavailable. Refresh the layout review.".into());}
 let rect=Rect{x:p.x,y:p.y,width:p.width,height:p.height};
 let target=if display=="saved"{let areas:Vec<_>=monitors.iter().map(|m|Rect{x:m.x,y:m.y,width:m.width,height:m.height}).collect();let scale=monitors.iter().map(|m|m.scale).fold(1.0_f64,f64::max);recover(rect,&areas,(32.0*scale).ceil() as u32).unwrap_or(rect)}else{
  let m=monitors.iter().find(|m|m.key==display).ok_or("Selected display is no longer connected. Review again.")?;let width=p.width.min(m.width);let height=p.height.min(m.height);Rect{x:m.x.saturating_add(((m.width-width)/2) as i32),y:m.y.saturating_add(((m.height-height)/2) as i32),width,height}
 };
 let geometry=Placement{x:target.x,y:target.y,width:target.width,height:target.height,..p.clone()};Ok(RestorePreview{display:display.into(),geometry,displays:serde_json::to_string(&monitors).map_err(|e|e.to_string())?})
}
#[tauri::command(async)]
pub fn console_layout_preview(window:tauri::WebviewWindow,name:String,expected_revision:u64,label:String,display:String)->Result<RestorePreview,String>{
 caller(&window)?;let library={let _guard=LOCK.lock().map_err(|_|"Layouts unavailable")?;read()?};if library.revision!=expected_revision{return Err("Saved layout changed. Refresh and review again.".into());}let layout=library.layouts.iter().find(|l|l.name==name).ok_or("Layout no longer exists")?;validate(layout)?;let p=layout.windows.iter().find(|p|p.label==label).ok_or("Window not in layout")?;plan(&window,p,&display)
}
#[derive(Clone,Serialize,Deserialize)]
pub struct Layout {pub name:String,pub windows:Vec<Placement>}
#[derive(Default,Serialize,Deserialize)]
struct Library {revision:u64,layouts:Vec<Layout>,#[serde(default)] startup_layout:Option<String>}
fn path()->Result<std::path::PathBuf,String>{if let Some(root)=crate::console_review::root(){return Ok(root.join("console_layouts.json"));}Ok(dirs::config_dir().ok_or("Configuration directory unavailable")?.join("structs-app").join("console_layouts.json"))}
/// A layout saved when the Console had a room it no longer has: a window on a
/// retired route opens the default room, and a window of a retired room becomes
/// the Console's own window unless the layout already places it. Pure.
pub fn carry_retired(windows:Vec<Placement>)->Vec<Placement>{
 let (gone,mut kept):(Vec<_>,Vec<_>)=windows.into_iter().partition(|p|retired_label(&p.label));
 for p in &mut kept{if retired_route(&p.route){p.route=DEFAULT_ROOM.into();}}
 if let Some(first)=gone.into_iter().next(){if !kept.iter().any(|p|p.label==CONSOLE_LABEL){kept.push(Placement{label:CONSOLE_LABEL.into(),route:DEFAULT_ROOM.into(),..first});}}
 kept
}
fn read()->Result<Library,String>{let mut library=read_file()?;for layout in &mut library.layouts{layout.windows=carry_retired(std::mem::take(&mut layout.windows));}Ok(library)}
fn read_file()->Result<Library,String>{match std::fs::read(path()?){Ok(bytes)=>serde_json::from_slice(&bytes).map_err(|e|e.to_string()),Err(e) if e.kind()==std::io::ErrorKind::NotFound=>Ok(Library::default()),Err(e)=>Err(e.to_string())}}
fn caller(window:&tauri::WebviewWindow)->Result<(),String>{if is_console_label(window.label()){Ok(())}else{Err("Open layouts in Console".into())}}
fn validate(layout:&Layout)->Result<(),String>{
 if layout.name.trim()!=layout.name||layout.name.is_empty()||layout.name.chars().count()>60||layout.name.chars().any(char::is_control){return Err("Use a layout name of 1–60 characters".into());}
 if layout.windows.is_empty()||layout.windows.len()>10{return Err("A layout needs 1–10 Console windows".into());}
 let mut seen=std::collections::HashSet::new();
 for p in &layout.windows{if !is_console_label(&p.label)||!seen.insert(&p.label)||p.width<100||p.height<100||p.width>32768||p.height>32768{return Err("Invalid or duplicate window placement".into());}console_route(&p.route)?;}
 Ok(())
}
#[tauri::command(async)]
pub fn console_layouts_read(app:tauri::AppHandle,window:tauri::WebviewWindow)->Result<serde_json::Value,String>{
 caller(&window)?;let library={let _guard=LOCK.lock().map_err(|_|"Layouts unavailable")?;read()?};let mut windows=Vec::new();
 for (label,w) in app.webview_windows(){if !is_console_label(&label){continue;}let pos=w.outer_position().map_err(|e|e.to_string())?;let size=w.outer_size().map_err(|e|e.to_string())?;let route=w.url().map_err(|e|e.to_string())?.fragment().unwrap_or("armada").to_string();console_route(&route)?;windows.push(Placement{label,route,x:pos.x,y:pos.y,width:size.width,height:size.height,maximized:w.is_maximized().map_err(|e|e.to_string())?});}
 windows.sort_by(|a,b|a.label.cmp(&b.label));Ok(serde_json::json!({"revision":library.revision,"layouts":library.layouts,"windows":windows,"current_label":window.label(),"displays":displays(&window)?,"startup_layout":library.startup_layout,"startup_report":STARTUP_REPORT.lock().ok().and_then(|v|v.clone())}))
}
#[tauri::command(async)]
pub fn console_layout_save(window:tauri::WebviewWindow,expected_revision:u64,layout:Layout,remove:Option<bool>)->Result<u64,String>{
 caller(&window)?;validate(&layout)?;let _guard=LOCK.lock().map_err(|_|"Layouts unavailable")?;let mut library=read()?;
 if library.revision!=expected_revision{return Err("Layouts changed in another window. Refresh before saving.".into());}
 if remove.unwrap_or(false)&&library.startup_layout.as_deref()==Some(&layout.name){library.startup_layout=None;}
 library.layouts.retain(|l|l.name!=layout.name);if !remove.unwrap_or(false){if library.layouts.len()>=50{return Err("Keep at most 50 layouts".into());}library.layouts.push(layout);library.layouts.sort_by(|a,b|a.name.cmp(&b.name));}
 write(&mut library)
}
fn write(library:&mut Library)->Result<u64,String>{
 library.revision=library.revision.checked_add(1).ok_or("Layout revision exhausted")?;let file=path()?;std::fs::create_dir_all(file.parent().ok_or("Invalid configuration path")?).map_err(|e|e.to_string())?;let temp=file.with_extension("tmp");std::fs::write(&temp,serde_json::to_vec_pretty(library).map_err(|e|e.to_string())?).map_err(|e|e.to_string())?;std::fs::rename(temp,file).map_err(|e|e.to_string())?;Ok(library.revision)
}
#[tauri::command(async)]
pub fn console_layout_startup(window:tauri::WebviewWindow,expected_revision:u64,name:Option<String>)->Result<u64,String>{
 caller(&window)?;let _guard=LOCK.lock().map_err(|_|"Layouts unavailable")?;let mut library=read()?;
 if library.revision!=expected_revision{return Err("Layouts changed. Refresh before changing startup.".into());}
 if let Some(name)=&name{let layout=library.layouts.iter().find(|l|&l.name==name).ok_or("Layout no longer exists")?;validate(layout)?;}
 library.startup_layout=name;write(&mut library)
}

/// Return true when a named layout owns Console startup instead of last-session flags.
pub fn restore_startup(app:&tauri::AppHandle)->bool{
 let library=match read(){Ok(v)=>v,Err(e)=>{eprintln!("[Console layouts] Startup read failed: {e}");return false;}};
 let Some(name)=&library.startup_layout else{return false;};
 let Some(layout)=library.layouts.iter().find(|l|&l.name==name) else{return false;};
 if let Err(e)=validate(layout){eprintln!("[Console layouts] Invalid startup layout: {e}");return false;}
 let mut failed=false;let mut rows=Vec::new();
 for p in &layout.windows{match restore_placement(app,p,None){
  Ok(result)=>rows.push(serde_json::json!({"window":p,"state":if result["adjusted"]==true{"Restored · placement adjusted"}else{"Restored"}})),
  Err(error)=>{failed=true;rows.push(serde_json::json!({"window":p,"state":"Failed","error":error}));}
 }}
 if let Ok(mut report)=STARTUP_REPORT.lock(){*report=Some(serde_json::json!({"name":name,"revision":library.revision,"rows":rows,"source":"startup"}));}
 if failed{if let Err(error)=super::command_windows::open_console_window(app.clone(),Some("settings/settings/windows".into())){eprintln!("[Console layouts] Could not open startup report: {error}");}}
 true
}
#[tauri::command(async)]
pub fn console_layout_restore(app:tauri::AppHandle,window:tauri::WebviewWindow,name:String,expected_revision:u64,label:String,preview:RestorePreview)->Result<serde_json::Value,String>{
 caller(&window)?;let p={let _guard=LOCK.lock().map_err(|_|"Layouts unavailable")?;let library=read()?;if library.revision!=expected_revision{return Err("Saved layout changed. Refresh and review it again.".into());}let layout=library.layouts.iter().find(|l|l.name==name).ok_or("Layout no longer exists")?;validate(layout)?;layout.windows.iter().find(|p|p.label==label).ok_or("Window not in saved layout")?.clone()};
 let fresh=plan(&window,&p,&preview.display)?;if fresh!=preview{return Err("Display configuration or placement changed. Review the layout again before restoring.".into());}
 restore_placement(&app,&p,Some(&preview.geometry))
}
fn restore_placement(app:&tauri::AppHandle,p:&Placement,reviewed:Option<&Placement>)->Result<serde_json::Value,String>{
 let existing=app.get_webview_window(&p.label).is_some();open_console_at(app.clone(),&p.label,if existing{None}else{Some(p.route.clone())})?;let w=app.get_webview_window(&p.label).ok_or("Window did not open")?;
 let rect=super::window_placement::Rect{x:p.x,y:p.y,width:p.width,height:p.height};
 let geometry=match reviewed{Some(g)=>g.clone(),None=>plan(&w,p,"saved")?.geometry};
 let target=super::window_placement::Rect{x:geometry.x,y:geometry.y,width:geometry.width,height:geometry.height};
 w.unmaximize().map_err(|e|e.to_string())?;let outer=w.outer_size().map_err(|e|e.to_string())?;let inner=w.inner_size().map_err(|e|e.to_string())?;
 w.set_size(tauri::PhysicalSize::new(target.width.saturating_sub(outer.width.saturating_sub(inner.width)).max(1),target.height.saturating_sub(outer.height.saturating_sub(inner.height)).max(1))).map_err(|e|e.to_string())?;w.set_position(tauri::PhysicalPosition::new(target.x,target.y)).map_err(|e|e.to_string())?;
 if p.maximized{w.maximize().map_err(|e|e.to_string())?;}
 let hash=serde_json::to_string(&format!("#{}",p.route)).map_err(|e|e.to_string())?;if existing{w.eval(&format!("if(location.hash!=={hash})location.hash={hash}")).map_err(|e|e.to_string())?;}
 Ok(serde_json::json!({"label":p.label,"adjusted":target!=rect,"status":"restored"}))
}

#[cfg(test)]
mod tests {
    use super::*;
    fn at(label:&str,route:&str)->Placement{Placement{label:label.into(),route:route.into(),x:10,y:20,width:800,height:600,maximized:false}}
    fn seen(windows:Vec<Placement>)->Vec<(String,String)>{carry_retired(windows).into_iter().map(|p|(p.label,p.route)).collect()}
    fn pair(label:&str,route:&str)->(String,String){(label.into(),route.into())}

    #[test]
    fn a_saved_layout_with_a_decks_window_opens_the_console_at_its_default_room() {
        // A Decks window alone: the Console's own window, where the Decks window was.
        let only=carry_retired(vec![at("console-decks","decks/saved/night-watch")]);
        assert_eq!(only.len(),1);
        assert_eq!((only[0].label.as_str(),only[0].route.as_str(),only[0].x,only[0].width),("console",DEFAULT_ROOM,10,800));
        // Beside the Console's own window it is dropped; the others keep their order.
        assert_eq!(seen(vec![at("console-decks","decks"),at("console","energy/vault"),at("console-lab","lab/stats")]),[pair("console","energy/vault"),pair("console-lab","lab/stats")]);
        // A window still in use that was left on a Decks route opens the default room.
        assert_eq!(seen(vec![at("console","decks/library"),at("console-comms","comms")]),[pair("console",DEFAULT_ROOM),pair("console-comms","comms")]);
        // What is carried is a layout the Console accepts; one with no Decks in it is untouched.
        for windows in [vec![at("console-decks","decks")],vec![at("console","decks/x"),at("console-decks","decks")]]{
            assert!(validate(&Layout{name:"War".into(),windows:carry_retired(windows)}).is_ok());
        }
        let plain=vec![at("console","armada/raids"),at("console-comms","comms")];
        assert!(carry_retired(plain.clone())==plain);
    }
}
