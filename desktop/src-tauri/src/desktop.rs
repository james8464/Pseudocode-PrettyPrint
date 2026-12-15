use tauri::{
    menu::{Menu, MenuEvent, MenuItem, SubmenuBuilder, HELP_SUBMENU_ID, WINDOW_SUBMENU_ID},
    AppHandle, Manager, WebviewUrl, WebviewWindow, WebviewWindowBuilder,
};

#[tauri::command]
pub async fn open_preferences(app: AppHandle) -> Result<(), String> {
    // reopen the same settings window rather than making a second editor
    if let Some(window) = app.get_webview_window("preferences") {
        window.unminimize().map_err(|error| error.to_string())?;
        return window.set_focus().map_err(|error| error.to_string());
    }

    WebviewWindowBuilder::new(
        &app,
        "preferences",
        WebviewUrl::App("preferences.html".into()),
    )
    .title("PrettyPrint Settings")
    .inner_size(430., 520.)
    .min_inner_size(355., 390.)
    .center()
    .build()
    .map_err(|error| error.to_string())?;
    Ok(())
}

#[tauri::command]
pub fn close_preferences(window: WebviewWindow) -> Result<(), String> {
    if window.label() != "preferences" {
        return Err("Only the settings window can be dismissed.".into());
    }
    window.close().map_err(|error| error.to_string())
}

#[tauri::command]
pub fn toggle_fullscreen(window: WebviewWindow) -> Result<(), String> {
    let full = window.is_fullscreen().map_err(|error| error.to_string())?;
    window
        .set_fullscreen(!full)
        .map_err(|error| error.to_string())
}

pub fn menu(app: &AppHandle) -> tauri::Result<Menu<tauri::Wry>> {
    let action = |id, title, shortcut| MenuItem::with_id(app, id, title, true, Some(shortcut));
    let settings = action("preferences", "Settings…", "CmdOrCtrl+,")?;

    #[cfg(target_os = "macos")]
    let application = SubmenuBuilder::new(app, "PrettyPrint")
        .about(None)
        .item(&settings)
        .separator()
        .services()
        .separator()
        .hide()
        .hide_others()
        .show_all()
        .separator()
        .quit()
        .build()?;

    let file = SubmenuBuilder::new(app, "File")
        .item(&action("tabs", "New Tab", "CmdOrCtrl+T")?)
        .item(&action("open", "Open…", "CmdOrCtrl+O")?)
        .item(&action("save", "Save Source…", "CmdOrCtrl+S")?)
        .item(&action("export", "Export…", "CmdOrCtrl+E")?)
        .separator()
        .close_window();
    #[cfg(not(target_os = "macos"))]
    let file = file.separator().item(&settings).quit();
    let file = file.build()?;

    let edit = SubmenuBuilder::new(app, "Edit")
        .undo()
        .redo()
        .separator()
        .cut()
        .copy()
        .item(&action("copy", "Copy Formatted", "CmdOrCtrl+Shift+C")?)
        .paste()
        .select_all()
        .separator()
        .item(&action("find", "Find and Replace…", "CmdOrCtrl+F")?)
        .build()?;

    let view = SubmenuBuilder::new(app, "View")
        .item(&action("commands", "Command Palette…", "CmdOrCtrl+K")?)
        .text("focus", "Toggle Focus Mode")
        .separator()
        .item(&action("zoom-in", "Zoom In", "CmdOrCtrl+=")?)
        .item(&action("zoom-out", "Zoom Out", "CmdOrCtrl+-")?)
        .item(&action("zoom-reset", "Actual Size", "CmdOrCtrl+0")?)
        .separator();
    #[cfg(target_os = "macos")]
    let view = view.fullscreen();
    #[cfg(not(target_os = "macos"))]
    let view = view.item(&action("fullscreen", "Toggle Full Screen", "F11")?);
    let view = view.build()?;
    let window = SubmenuBuilder::with_id(app, WINDOW_SUBMENU_ID, "Window")
        .minimize()
        .maximize()
        .build()?;
    let help =
        SubmenuBuilder::with_id(app, HELP_SUBMENU_ID, "Help").text("updates", "Check for Updates…");
    #[cfg(not(target_os = "macos"))]
    let help = help.about(None);
    let help = help.build()?;
    Menu::with_items(
        app,
        &[
            #[cfg(target_os = "macos")]
            &application,
            &file,
            &edit,
            &view,
            &window,
            &help,
        ],
    )
}

pub fn menu_event(app: &AppHandle, event: MenuEvent) {
    // native editing and window items stay with the operating system
    let command = event.id().as_ref();
    match command {
        "tabs" | "open" | "save" | "export" | "copy" | "find" | "commands" | "focus"
        | "zoom-in" | "zoom-out" | "zoom-reset" | "fullscreen" | "updates" | "preferences" => {}
        _ => return,
    }
    if let Some(main) = app.get_webview_window("main") {
        if command != "preferences" {
            let _ = main.set_focus();
        }
        let _ = main.eval(format!(
            "window.dispatchEvent(new CustomEvent('prettyprint-command', {{detail:'{command}'}}));"
        ));
    }
}
