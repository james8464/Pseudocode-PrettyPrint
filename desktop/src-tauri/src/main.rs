#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod desktop;
mod output;
mod updates;

use tauri::Manager;

use std::io::{Read, Write};

use rfd::AsyncFileDialog;
use serde::Serialize;

const MAX_SOURCE_BYTES: u64 = 2_000_000;

#[derive(Serialize)]
struct SourceFile {
    name: String,
    text: String,
}

#[tauri::command]
async fn open_source() -> Result<Option<SourceFile>, String> {
    let Some(file) = AsyncFileDialog::new()
        .set_title("Open Pseudocode")
        .add_filter("Pseudocode", &["txt", "pseudo", "pseudocode", "psc"])
        .pick_file()
        .await
    else {
        return Ok(None);
    };

    let name = file.file_name();
    let reader = std::fs::File::open(file.path()).map_err(|_| "Could not open the file.")?;

    let text = read_source(reader)?;
    Ok(Some(SourceFile { name, text }))
}

fn read_source(reader: impl Read) -> Result<String, String> {
    // read one extra byte to distinguish a full buffer from an oversized file
    let mut data = Vec::new();
    reader
        .take(MAX_SOURCE_BYTES + 1)
        .read_to_end(&mut data)
        .map_err(|_| "Could not read the file.")?;
    if data.len() as u64 > MAX_SOURCE_BYTES {
        return Err("Choose a file smaller than 2 MB.".into());
    }
    // tolerate a UTF-8 byte order mark from older text editors
    if data.starts_with(&[0xef, 0xbb, 0xbf]) {
        data.drain(..3);
    }
    String::from_utf8(data).map_err(|_| "The file is not valid UTF-8.".to_owned())
}

#[tauri::command]
async fn save_file(
    name: String,
    text: String,
    rich: bool,
    rule_file: Option<bool>,
    format: Option<String>,
) -> Result<Option<String>, String> {
    let export =
        output::Export::prepare(text, format.as_deref(), rich, rule_file.unwrap_or(false))?;
    let Some(file) = AsyncFileDialog::new()
        .set_title(export.title)
        .set_file_name(export.suggested_name(name))
        .add_filter(export.filter, &[export.extension])
        .save_file()
        .await
    else {
        return Ok(None);
    };
    save_bytes(file.path(), &export.bytes)?;
    Ok(Some(file.file_name()))
}

fn save_bytes(path: &std::path::Path, bytes: &[u8]) -> Result<(), String> {
    let directory = path
        .parent()
        .ok_or("Could not access the selected folder.")?;

    // stage beside the destination so publishing stays on the same filesystem
    let mut temp = tempfile::NamedTempFile::new_in(directory)
        .map_err(|_| "Could not write to the selected folder.")?;
    temp.write_all(bytes)
        .map_err(|_| "Could not write the file.")?;
    temp.as_file()
        .sync_all()
        .map_err(|_| "Could not save the file.")?;
    temp.persist(path).map_err(|_| "Could not save the file.")?;
    Ok(())
}

#[cfg(target_os = "macos")]
#[allow(non_snake_case)]
fn set_application_icon() {
    use objc2::{AllocAnyThread, MainThreadMarker};
    use objc2_app_kit::{NSApplication, NSImage};
    use objc2_foundation::NSData;

    if let Some(mainThread) = MainThreadMarker::new() {
        let app = NSApplication::sharedApplication(mainThread);
        let data = NSData::with_bytes(include_bytes!("../icons/icon.png"));
        if let Some(icon) = NSImage::initWithData(NSImage::alloc(), &data) {
            // the main-thread marker also covers this AppKit call
            unsafe { app.setApplicationIconImage(Some(&icon)) };
        }
    }
}

fn checking_startup() -> bool {
    std::env::args_os().any(|argument| argument == "--verify-startup")
}

#[tauri::command]
fn installed_version() -> &'static str {
    env!("CARGO_PKG_VERSION")
}

#[tauri::command]
fn finish_startup_check(app: tauri::AppHandle) {
    if checking_startup() {
        app.exit(0);
    }
}

#[allow(non_snake_case)]
fn main() {
    let verifyStartup = checking_startup();
    tauri::Builder::default()
        .menu(desktop::menu)
        .on_menu_event(desktop::menu_event)
        .on_window_event(|window, event| {
            if window.label() == "main" && matches!(event, tauri::WindowEvent::Destroyed) {
                if let Some(settings) = window.get_webview_window("preferences") {
                    let _ = settings.close();
                }
            }
        })
        .setup(|_| {
            #[cfg(target_os = "macos")]
            set_application_icon();
            Ok(())
        })
        .on_page_load(move |webview, payload| {
            // wait for formatted output before reporting a successful smoke test
            if verifyStartup && payload.event() == tauri::webview::PageLoadEvent::Finished {
                let (selector, command) = if webview.label() == "preferences" {
                    ("#preferences #done", "finish_startup_check")
                } else {
                    ("#preview .code-keyword", "open_preferences")
                };
                // wait for both module scripts to initialise on slower machines
                let _ = webview.eval(format!(
                    "const smokeTimer = setInterval(() => {{
                        if (!document.querySelector('{selector}')) return;
                        if (document.getElementById('copy')?.disabled) return;
                        clearInterval(smokeTimer);
                        window.__TAURI__.core.invoke('{command}');
                    }}, 50);"
                ));
            }
        })
        .invoke_handler(tauri::generate_handler![
            desktop::open_preferences,
            desktop::close_preferences,
            desktop::toggle_fullscreen,
            updates::check_updates,
            installed_version,
            open_source,
            save_file,
            output::copy_formatted,
            output::copy_text,
            output::copy_image,
            output::copy_rtf,
            finish_startup_check
        ])
        .run(tauri::generate_context!())
        .expect("Unable to start Pseudocode PrettyPrint");
}

#[cfg(test)]
mod tests {
    use super::{read_source, save_bytes, MAX_SOURCE_BYTES};

    #[test]
    fn accepts_utf8_with_a_bom_and_rejects_malformed_input() {
        let source = "\u{feff}OUTPUT α ← 3\r\n";
        assert_eq!(read_source(source.as_bytes()).unwrap(), "OUTPUT α ← 3\r\n");
        assert!(read_source(&[0xff, 0xfe][..]).is_err());
    }

    #[test]
    fn checks_the_byte_limit_before_decoding() {
        let data = vec![b'x'; MAX_SOURCE_BYTES as usize + 1];
        assert!(read_source(&data[..data.len() - 1]).is_ok());
        assert!(read_source(&data[..]).is_err());
    }

    #[test]
    fn replaces_content_and_cleans_up_failed_saves() {
        let directory = tempfile::tempdir().unwrap();
        let path = directory.path().join("sample.pseudo");
        save_bytes(&path, b"Longer initial content").unwrap();
        save_bytes(&path, "OUTPUT α".as_bytes()).unwrap();
        assert_eq!(std::fs::read_to_string(&path).unwrap(), "OUTPUT α");

        let folder = directory.path().join("folder");
        std::fs::create_dir(&folder).unwrap();
        assert!(save_bytes(&folder, b"new content").is_err());
        assert!(folder.is_dir());
        assert_eq!(std::fs::read_dir(directory.path()).unwrap().count(), 2);
    }
}
