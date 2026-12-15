use tauri::menu::{AboutMetadataBuilder, Menu, MenuBuilder, MenuItemBuilder, SubmenuBuilder};
use tauri::{AppHandle, Manager, Runtime};

/// Menu actions handled in main.rs `on_menu_event`.
pub const CONSOLE_MENU_ID: &str = "open_console";
pub const TUTORIAL_MENU_ID: &str = "launch_tutorial";

/// Structs ▸ Settings… (⌘,): the Console at System ▸ Settings.
pub const SETTINGS_MENU_ID: &str = "open_settings";
pub const SETTINGS_ROUTE: &str = "settings/settings";
/// Window ▸ Simulator.
pub const SIMULATOR_MENU_ID: &str = "open_simulator";
/// Window ▸ Game: the game window, raised.
pub const GAME_MENU_ID: &str = "open_game";
/// Window ▸ Messages: the Messages window (chat.html), opened or raised.
pub const MESSAGES_MENU_ID: &str = "open_messages";
/// Window ▸ Console Area ▸ <area>: `console_area:<route>`.
pub const AREA_MENU_PREFIX: &str = "console_area:";
/// View ▸ Text Size ▸ <size>: `text_size:<size>`.
pub const TEXT_MENU_PREFIX: &str = "text_size:";
/// The sizes the Console draws at (`TEXT_SIZES` in console/shell.js).
pub const TEXT_SIZES: &[(&str, &str)] = &[("small", "Small"), ("medium", "Medium"), ("large", "Large"), ("xlarge", "Projector")];
/// The Console's areas as Window ▸ Console Area lists them: the rail
/// (mcp/tray.rs `ROOMS`), then the Console's own Messages page. In a submenu
/// named for the Console so that page is never taken for the Messages window.
pub fn window_areas() -> Vec<(&'static str, &'static str)> {
    crate::mcp::tray::ROOMS.iter().copied().chain([("comms", "Messages")]).collect()
}

/// What a menu item's id asks for. Pure, so the table is tested without a window.
#[derive(Debug, PartialEq)]
pub enum MenuPick {
    Console(Option<String>),
    Game,
    Messages,
    Simulator,
    TextSize(&'static str),
}

pub fn pick(id: &str) -> Option<MenuPick> {
    if id == CONSOLE_MENU_ID { return Some(MenuPick::Console(None)); }
    if id == SETTINGS_MENU_ID { return Some(MenuPick::Console(Some(SETTINGS_ROUTE.into()))); }
    if id == GAME_MENU_ID { return Some(MenuPick::Game); }
    if id == MESSAGES_MENU_ID { return Some(MenuPick::Messages); }
    if id == SIMULATOR_MENU_ID { return Some(MenuPick::Simulator); }
    if let Some(route) = id.strip_prefix(AREA_MENU_PREFIX) {
        return window_areas().iter().any(|(r, _)| *r == route).then(|| MenuPick::Console(Some(route.to_string())));
    }
    if let Some(size) = id.strip_prefix(TEXT_MENU_PREFIX) {
        return TEXT_SIZES.iter().find(|(s, _)| *s == size).map(|(s, _)| MenuPick::TextSize(s));
    }
    None
}

/// The script a Console window runs for View ▸ Text Size (`window.ConsoleTextSize` in console/shell.js).
pub fn text_size_script(size: &str) -> String {
    format!("try {{ if (window.ConsoleTextSize) window.ConsoleTextSize('{size}'); }} catch (e) {{}}")
}

/// Bring the game window to the front: out of the Dock, on screen, with the keyboard.
pub fn show_game(app: &AppHandle) {
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.unminimize();
        let _ = window.show();
        let _ = window.set_focus();
    }
}

/// The Messages window: opened if it is closed, raised if it is open.
pub fn show_messages(app: &AppHandle) {
    if let Some(window) = app.get_webview_window(&crate::matrix::chat_window_label(None)) { let _ = window.show(); }
    if let Err(error) = crate::matrix::open_chat_window(app.clone()) {
        eprintln!("[Structs Menu] Messages launch failed: {error}");
    }
}

/// Run a menu item that belongs to the Console (Window ▸ …, Structs ▸
/// Settings…, View ▸ Text Size). Returns whether the id was one of these.
pub fn handle(app: &AppHandle, id: &str) -> bool {
    let Some(pick) = pick(id) else { return false };
    match pick {
        MenuPick::Console(route) => {
            if let Err(error) = crate::mcp::command_windows::open_console_window(app.clone(), route) {
                eprintln!("[Structs Menu] Console launch failed: {error}");
            }
        }
        MenuPick::Game => show_game(app),
        MenuPick::Messages => show_messages(app),
        MenuPick::Simulator => {
            if let Err(error) = crate::simulator::simulator_open(app.clone()) {
                eprintln!("[Structs Menu] Simulator launch failed: {error}");
            }
        }
        MenuPick::TextSize(size) => {
            // The size is kept by the page (one store for every Console window); a closed Console is opened first.
            if !crate::mcp::command_windows::console_is_open(app) {
                let _ = crate::mcp::command_windows::open_console_window(app.clone(), None);
            }
            let script = text_size_script(size);
            for (label, window) in app.webview_windows() {
                // A map window is drawn with the Console's kit and follows the same size (console/map-window.js).
                if crate::mcp::command_windows::is_console_label(&label) || label.starts_with(crate::mcp::raid_view::LABEL_PREFIX) { let _ = window.eval(&script); }
            }
        }
    }
    true
}

const ABOUT_COMMENTS: &str = "In the distant future the species of the galaxy are embroiled in a race for Alpha Matter, the rare and dangerous substance that fuels galactic civilization. Players take command of Structs, a race of sentient machines, and must forge alliances, conquer enemies and expand their influence to control Alpha Matter and the fate of the galaxy.\n\nStructs is a decentralized game in the Cosmos ecosystem, operated and governed by our community of players — ensuring Structs remains online as long as there are players to play it.";

pub fn build<R: Runtime>(app: &AppHandle<R>) -> tauri::Result<Menu<R>> {
    let about = AboutMetadataBuilder::new()
        .name(Some("Structs"))
        .version(Some(env!("CARGO_PKG_VERSION")))
        .short_version(Some(env!("CARGO_PKG_VERSION")))
        .copyright(Some("© Slow Ninja Inc."))
        .website(Some("https://playstructs.com"))
        .website_label(Some("playstructs.com"))
        .comments(Some(ABOUT_COMMENTS))
        .build();

    let console_item = MenuItemBuilder::with_id(CONSOLE_MENU_ID, "Console").build(app)?;
    let settings_item = MenuItemBuilder::with_id(SETTINGS_MENU_ID, "Settings…").accelerator("CmdOrCtrl+,").build(app)?;
    let simulator_item = MenuItemBuilder::with_id(SIMULATOR_MENU_ID, "Simulator").build(app)?;
    let game_item = MenuItemBuilder::with_id(GAME_MENU_ID, "Game").build(app)?;
    let messages_item = MenuItemBuilder::with_id(MESSAGES_MENU_ID, "Messages").build(app)?;
    // View ▸ Text Size: where a presenter looks for it.
    let mut text_menu = SubmenuBuilder::new(app, "Text Size");
    for (size, label) in TEXT_SIZES {
        text_menu = text_menu.item(&MenuItemBuilder::with_id(format!("{TEXT_MENU_PREFIX}{size}"), *label).build(app)?);
    }
    let text_menu = text_menu.build()?;
    // Window ▸ Console Area ▸ one item per area of the Console, in rail order.
    // No key of their own: the game window has the keyboard, and ⌘K is the fast way.
    let mut area_menu = SubmenuBuilder::new(app, "Console Area");
    for (route, label) in window_areas() {
        area_menu = area_menu.item(&MenuItemBuilder::with_id(format!("{AREA_MENU_PREFIX}{route}"), label).build(app)?);
    }
    let area_menu = area_menu.build()?;

    #[cfg(target_os = "macos")]
    {
        let app_menu = SubmenuBuilder::new(app, "Structs")
            .about(Some(about))
            .separator()
            .item(&settings_item)
            .separator()
            .services()
            .separator()
            .hide()
            .hide_others()
            .show_all()
            .separator()
            .quit()
            .build()?;

        let edit_menu = SubmenuBuilder::new(app, "Edit")
            .undo()
            .redo()
            .separator()
            .cut()
            .copy()
            .paste()
            .select_all()
            .build()?;

        let view_menu = SubmenuBuilder::new(app, "View").item(&text_menu).separator().fullscreen().build()?;

        // The way back to each window after it is closed or lost: the game,
        // the Console, the Messages window and the Simulator, then the
        // Console's areas in a submenu of their own.
        let window_menu = SubmenuBuilder::new(app, "Window")
            .minimize()
            .separator()
            .item(&game_item)
            .item(&console_item)
            .item(&messages_item)
            .item(&simulator_item)
            .separator()
            .item(&area_menu)
            .separator()
            .close_window()
            .build()?;
        // …and every window that is open now (a popped-out Map, a Messages
        // window, the Console, the game), by its title: macOS keeps that list
        // itself, at the foot of the application's Window menu, once the menu
        // is named as such. The static items above only OPEN things; without
        // this an open Map or Messages window could not be found from here.
        if let Err(error) = window_menu.set_as_windows_menu_for_nsapp() {
            eprintln!("[Structs Menu] Window list unavailable: {error}");
        }

        // The webapp offers Combat Training on its own terms, once per install
        // (TutorialMode.offerIfUndecided). Anyone who answered it — skipped it,
        // or played it and wants another run — has no way back in from the game,
        // so the desktop app carries its own entry point.
        let tutorial_item = MenuItemBuilder::with_id(TUTORIAL_MENU_ID, "Combat Training")
            .build(app)?;
        let help_menu = SubmenuBuilder::new(app, "Help")
            .item(&tutorial_item)
            .build()?;

        return MenuBuilder::new(app)
            .items(&[&app_menu, &edit_menu, &view_menu, &window_menu, &help_menu])
            .build();
    }

    #[cfg(not(target_os = "macos"))]
    {
        let tutorial_item = MenuItemBuilder::with_id(TUTORIAL_MENU_ID, "Combat Training")
            .build(app)?;
        let help_menu = SubmenuBuilder::new(app, "Help")
            .item(&tutorial_item)
            .separator()
            .about(Some(about))
            .build()?;
        let view_menu = SubmenuBuilder::new(app, "View").item(&game_item).item(&console_item).item(&messages_item).item(&simulator_item)
            .separator().item(&area_menu).separator().item(&text_menu).separator().item(&settings_item).build()?;
        MenuBuilder::new(app).items(&[&view_menu, &help_menu]).build()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_window_menu_lists_the_console_its_areas_and_the_simulator() {
        let areas = window_areas();
        assert_eq!(areas.iter().map(|(_, label)| *label).collect::<Vec<_>>(), ["Armada", "Energy", "Assets", "Guild", "Work", "Intel", "Sim", "System", "Messages"]);
        for (route, _) in &areas {
            assert!(crate::mcp::command_windows::console_route(route).is_ok(), "{route}");
            assert_eq!(pick(&format!("{AREA_MENU_PREFIX}{route}")), Some(MenuPick::Console(Some((*route).to_string()))));
        }
        assert_eq!(pick(CONSOLE_MENU_ID), Some(MenuPick::Console(None)));
        assert_eq!(pick(SIMULATOR_MENU_ID), Some(MenuPick::Simulator));
        // The game window and the Messages window have their own entries; the
        // Console's Messages page is `console_area:comms`, under Console Area.
        assert_eq!(pick(GAME_MENU_ID), Some(MenuPick::Game));
        assert_eq!(pick(MESSAGES_MENU_ID), Some(MenuPick::Messages));
        assert_eq!(pick("console_area:comms"), Some(MenuPick::Console(Some("comms".into()))));
        let src = include_str!("menu.rs");
        assert!(src.contains(r#"with_id(GAME_MENU_ID, "Game")"#) && src.contains(r#"with_id(MESSAGES_MENU_ID, "Messages")"#));
        assert!(src.contains(r#"SubmenuBuilder::new(app, "Console Area")"#));
        assert_eq!(crate::matrix::chat_window_label(None), "chat");
        // Not an area: nothing opens.
        assert_eq!(pick("console_area:decks"), None);
        assert_eq!(pick("console_area:armada/../x"), None);
        assert_eq!(pick(TUTORIAL_MENU_ID), None);
    }

    #[test]
    fn settings_opens_system_settings_and_text_size_reaches_the_page() {
        assert_eq!(pick(SETTINGS_MENU_ID), Some(MenuPick::Console(Some("settings/settings".into()))));
        assert!(crate::mcp::command_windows::console_route(SETTINGS_ROUTE).is_ok());
        for (size, _) in TEXT_SIZES { assert_eq!(pick(&format!("{TEXT_MENU_PREFIX}{size}")), Some(MenuPick::TextSize(size))); }
        assert_eq!(pick("text_size:huge"), None);
        assert_eq!(pick("text_size:large'); alert(1); ('"), None);
        assert_eq!(text_size_script("large"), "try { if (window.ConsoleTextSize) window.ConsoleTextSize('large'); } catch (e) {}");
        // The Window menu is the application's windows menu: macOS lists every open window (Map, Messages) in it.
        assert!(include_str!("menu.rs").contains("window_menu.set_as_windows_menu_for_nsapp()"));
        // The page's own list of sizes and the menu's are one.
        let shell = include_str!("../../frontend/console/shell.js");
        assert!(shell.contains("TEXT_SIZES = ['small', 'medium', 'large', 'xlarge']") && shell.contains("window.ConsoleTextSize"));
    }
}
