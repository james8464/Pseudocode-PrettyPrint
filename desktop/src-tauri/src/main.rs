#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod providers;

use std::io::{Read, Write};

use rfd::AsyncFileDialog;
use serde::Serialize;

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
    let mut data = Vec::new();
    reader
        .take(2_000_001)
        .read_to_end(&mut data)
        .map_err(|_| "Could not read the file.")?;
    if data.len() > 2_000_000 {
        return Err("Choose a file smaller than 2 MB.".into());
    }
    let data = data.strip_prefix(&[0xef, 0xbb, 0xbf]).unwrap_or(&data);
    let text = std::str::from_utf8(data)
        .map_err(|_| "The file is not valid UTF-8.")?
        .to_owned();
    Ok(Some(SourceFile { name, text }))
}

#[tauri::command]
async fn save_file(name: String, text: String, rich: bool) -> Result<Option<String>, String> {
    let (title, filter, extension) = if rich {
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
    let path = file.path();
    let directory = path.parent().ok_or("Could not access the selected folder.")?;
    let mut temp = tempfile::NamedTempFile::new_in(directory)
        .map_err(|_| "Could not write to the selected folder.")?;
    temp.write_all(text.as_bytes())
        .map_err(|_| "Could not write the file.")?;
    temp.as_file().sync_all().map_err(|_| "Could not save the file.")?;
    temp.persist(path).map_err(|_| "Could not save the file.")?;
    Ok(Some(file.file_name()))
}

#[tauri::command]
fn copy_formatted(text: String, html: String) -> Result<(), String> {
    arboard::Clipboard::new()
        .and_then(|mut clipboard| clipboard.set_html(html, Some(text)))
        .map_err(|_| "The system clipboard is unavailable.")
        .map_err(str::to_owned)
}

fn main() {
    tauri::Builder::default()
        .invoke_handler(tauri::generate_handler![
            open_source,
            save_file,
            copy_formatted,
            providers::classify
        ])
        .run(tauri::generate_context!())
        .expect("Unable to start Pseudocode PrettyPrint");
}
