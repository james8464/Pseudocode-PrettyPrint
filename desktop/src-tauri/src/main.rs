#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod providers;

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
) -> Result<Option<String>, String> {
    let (title, filter, extension) = if rule_file == Some(true) {
        ("Export Highlighting Rules", "PrettyPrint rules", "json")
    } else if rich {
        ("Export RTF", "Rich Text Format", "rtf")
    } else {
        ("Save Pseudocode", "Text", "txt")
    };
    let Some(file) = AsyncFileDialog::new()
        .set_title(title)
        .set_file_name(&name)
        .add_filter(filter, &[extension])
        .save_file()
        .await
    else {
        return Ok(None);
    };
    save_text(file.path(), &text)?;
    Ok(Some(file.file_name()))
}

fn save_text(path: &std::path::Path, text: &str) -> Result<(), String> {
    let directory = path
        .parent()
        .ok_or("Could not access the selected folder.")?;

    // stage beside the destination so publishing stays on the same filesystem
    let mut temp = tempfile::NamedTempFile::new_in(directory)
        .map_err(|_| "Could not write to the selected folder.")?;
    temp.write_all(text.as_bytes())
        .map_err(|_| "Could not write the file.")?;
    temp.as_file()
        .sync_all()
        .map_err(|_| "Could not save the file.")?;
    temp.persist(path).map_err(|_| "Could not save the file.")?;
    Ok(())
}

#[tauri::command]
fn copy_formatted(text: String, html: String) -> Result<(), String> {
    arboard::Clipboard::new()
        .and_then(|mut clipboard| clipboard.set_html(html, Some(text)))
        .map_err(|_| "The system clipboard is unavailable.")
        .map_err(str::to_owned)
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
fn finish_startup_check(app: tauri::AppHandle) {
    if checking_startup() {
        app.exit(0);
    }
}

#[allow(non_snake_case)]
fn main() {
    let verifyStartup = checking_startup();
    tauri::Builder::default()
        .setup(|_| {
            #[cfg(target_os = "macos")]
            set_application_icon();
            Ok(())
        })
        .on_page_load(move |webview, payload| {
            // wait for formatted output before reporting a successful smoke test
            if verifyStartup && payload.event() == tauri::webview::PageLoadEvent::Finished {
                let _ = webview.eval(
                    "const smokeTimer = setInterval(() => {
                        const preview = document.querySelector('#preview .code-keyword');
                        if (!preview || document.getElementById('copy').disabled) return;
                        clearInterval(smokeTimer);
                        window.__TAURI__.core.invoke('finish_startup_check');
                    }, 50);",
                );
            }
        })
        .invoke_handler(tauri::generate_handler![
            open_source,
            save_file,
            copy_formatted,
            providers::classify,
            finish_startup_check
        ])
        .run(tauri::generate_context!())
        .expect("Unable to start Pseudocode PrettyPrint");
}

#[cfg(test)]
mod tests {
    use super::{read_source, save_text, MAX_SOURCE_BYTES};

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
        save_text(&path, "Longer initial content").unwrap();
        save_text(&path, "OUTPUT α").unwrap();
        assert_eq!(std::fs::read_to_string(&path).unwrap(), "OUTPUT α");

        let folder = directory.path().join("folder");
        std::fs::create_dir(&folder).unwrap();
        assert!(save_text(&folder, "new content").is_err());
        assert!(folder.is_dir());
        assert_eq!(std::fs::read_dir(directory.path()).unwrap().count(), 2);
    }
}
