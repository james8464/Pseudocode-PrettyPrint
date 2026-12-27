use std::io::Cursor;

use base64::{engine::general_purpose::STANDARD, Engine};
use clipboard_rs::common::{ContentData, RustImage};
use clipboard_rs::{Clipboard, ClipboardContent, ClipboardContext, ContentFormat, RustImageData};
use image::{DynamicImage, ImageDecoder, ImageFormat, ImageReader, Limits};

// a short line of source can expand into a lot of inline colour declarations
const MAX_DOCUMENT_BYTES: usize = 128 * 1024 * 1024;
const MAX_PNG_BASE64: usize = 48_000_000;
const MAX_EDGE: u32 = 8192;
const MAX_PIXELS: u64 = 8_000_000;
const IMAGE_ERROR: &str = "Could not read the PNG image.";
const CLIPBOARD_ERROR: &str = "The system clipboard is unavailable.";

pub struct Export {
    pub title: &'static str,
    pub filter: &'static str,
    pub extension: &'static str,
    pub bytes: Vec<u8>,
}

fn check_document(text: &str) -> Result<(), String> {
    if text.len() > MAX_DOCUMENT_BYTES {
        return Err("The formatted document is too large. Try a smaller selection.".into());
    }
    // native clipboard formats can stop at the first null character
    if text.contains('\0') {
        return Err("Remove null characters before copying or exporting.".into());
    }
    Ok(())
}

fn check_rtf(rtf: &str) -> Result<(), String> {
    check_document(rtf)?;
    if !rtf.starts_with("{\\rtf1") || !rtf.trim_end().ends_with('}') {
        return Err("Could not read the rich text.".into());
    }
    Ok(())
}

fn decode_png(encoded: String) -> Result<(Vec<u8>, DynamicImage), String> {
    if encoded.len() > MAX_PNG_BASE64 {
        return Err("The PNG image is too large.".into());
    }
    let bytes = STANDARD.decode(encoded).map_err(|_| IMAGE_ERROR)?;

    // check the header before allocating a full canvas for the pixels
    let mut limits = Limits::default();
    limits.max_image_width = Some(MAX_EDGE);
    limits.max_image_height = Some(MAX_EDGE);
    limits.max_alloc = Some(64 * 1024 * 1024);
    let mut reader = ImageReader::with_format(Cursor::new(&bytes), ImageFormat::Png);
    reader.limits(limits);
    let decoder = reader.into_decoder().map_err(|_| IMAGE_ERROR)?;
    let (width, height) = decoder.dimensions();
    if u64::from(width) * u64::from(height) > MAX_PIXELS {
        return Err("Select fewer lines or reduce the image scale.".into());
    }
    let image = DynamicImage::from_decoder(decoder).map_err(|_| IMAGE_ERROR)?;
    Ok((bytes, image))
}

fn decode_archive(encoded: String) -> Result<Vec<u8>, String> {
    // word documents and image collections use the same zip container
    // save the bytes as supplied without extracting files on the user's machine
    if encoded.len() > MAX_DOCUMENT_BYTES.div_ceil(3) * 4 {
        return Err("The archive is too large. Try a smaller document.".into());
    }
    let bytes = STANDARD
        .decode(encoded)
        .map_err(|_| "Could not read the archive.")?;
    if bytes.len() > MAX_DOCUMENT_BYTES || !bytes.starts_with(b"PK\x03\x04") {
        return Err("Could not read the archive.".into());
    }
    Ok(bytes)
}

impl Export {
    pub fn prepare(
        text: String,
        format: Option<&str>,
        rich: bool,
        rules: bool,
    ) -> Result<Self, String> {
        // older callers still pass the original rich and rule flags
        let fallback = if rules {
            "json"
        } else if rich {
            "rtf"
        } else {
            "txt"
        };
        let extension = format.unwrap_or(fallback);
        let (title, filter, extension) = match extension {
            "txt" => ("Save Pseudocode", "Text", "txt"),
            "json" => ("Export Settings", "PrettyPrint settings", "json"),
            "rtf" => ("Export RTF", "Rich Text Format", "rtf"),
            "html" => ("Export HTML", "HTML document", "html"),
            "png" => ("Export PNG", "PNG image", "png"),
            "svg" => ("Export SVG", "Scalable vector image", "svg"),
            "zip" => ("Export Images", "ZIP archive", "zip"),
            "docx" => ("Export Word Document", "Word document", "docx"),
            "md" => ("Export Markdown", "Markdown document", "md"),
            "tex" => ("Export LaTeX", "LaTeX source", "tex"),
            _ => return Err("Choose a supported export format.".into()),
        };

        let bytes = if extension == "png" {
            // preserve the original PNG including transparency and colour profile
            decode_png(text)?.0
        } else if matches!(extension, "docx" | "zip") {
            decode_archive(text)?
        } else {
            if extension == "rtf" {
                check_rtf(&text)?;
            } else {
                check_document(&text)?;
            }
            text.into_bytes()
        };
        Ok(Self {
            title,
            filter,
            extension,
            bytes,
        })
    }

    pub fn suggested_name(&self, name: String) -> String {
        let fallback = || format!("Pseudocode.{}", self.extension);
        if name.len() > 255
            || name.starts_with(['.', ' '])
            || name.chars().any(invalid_filename_char)
        {
            return fallback();
        }

        // keep the displayed extension in sync with the chosen export format
        let Some((stem, extension)) = name.rsplit_once('.') else {
            return fallback();
        };
        let source = self.extension == "txt"
            && ["pseudo", "pseudocode", "psc"]
                .iter()
                .any(|suffix| extension.eq_ignore_ascii_case(suffix));
        if !source && !extension.eq_ignore_ascii_case(self.extension) {
            return fallback();
        }

        // windows reserves device names even with multiple extensions
        let device = stem
            .split('.')
            .next()
            .unwrap_or_default()
            .trim_end()
            .to_ascii_uppercase();
        let port = device
            .strip_prefix("COM")
            .or_else(|| device.strip_prefix("LPT"));
        if matches!(
            device.as_str(),
            "CON" | "NUL" | "PRN" | "AUX" | "CONIN$" | "CONOUT$"
        ) || matches!(
            port,
            Some("1" | "2" | "3" | "4" | "5" | "6" | "7" | "8" | "9" | "¹" | "²" | "³")
        ) {
            return fallback();
        }
        name
    }
}

fn invalid_filename_char(character: char) -> bool {
    // allow non-latin names but avoid invisible overrides that reorder the suffix
    character.is_control()
        || matches!(
            character,
            '/' | '\\' | ':' | '*' | '?' | '"' | '<' | '>' | '|'
                | '\u{202a}'..='\u{202e}' | '\u{2066}'..='\u{2069}'
        )
}

fn clipboard() -> Result<ClipboardContext, String> {
    ClipboardContext::new().map_err(|_| CLIPBOARD_ERROR.to_owned())
}

fn copy_document(rich: ClipboardContent, text: String) -> Result<(), String> {
    check_document(&text)?;
    let clipboard = clipboard()?;
    let format = rich.get_format();
    // use one write so the plain fallback doesn't replace the styled version
    clipboard
        .set(vec![rich, ClipboardContent::Text(text)])
        .map_err(|_| CLIPBOARD_ERROR)?;
    if !clipboard.has(format) || !clipboard.has(ContentFormat::Text) {
        return Err("Could not copy both formats. Try exporting a file instead.".into());
    }
    Ok(())
}

#[tauri::command]
pub async fn copy_formatted(text: String, html: String) -> Result<(), String> {
    check_document(&html)?;
    copy_document(ClipboardContent::Html(html), text)
}

#[tauri::command]
pub async fn copy_rtf(text: String, rtf: String) -> Result<(), String> {
    check_rtf(&rtf)?;
    copy_document(ClipboardContent::Rtf(rtf), text)
}

#[tauri::command]
pub async fn copy_text(text: String) -> Result<(), String> {
    check_document(&text)?;
    clipboard()?
        .set_text(text)
        .map_err(|_| CLIPBOARD_ERROR.into())
}

#[tauri::command]
pub async fn copy_image(png: String) -> Result<(), String> {
    crate::run_blocking(move || write_image(png)).await
}

fn write_image(png: String) -> Result<(), String> {
    let (_, image) = decode_png(png)?;
    let clipboard = clipboard()?;
    clipboard
        .set_image(RustImageData::from_dynamic_image(image))
        .map_err(|_| CLIPBOARD_ERROR)?;
    if !clipboard.has(ContentFormat::Image) {
        return Err("Could not copy the image. Try exporting a PNG instead.".into());
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    #[cfg(any(target_os = "windows", target_os = "macos"))]
    fn native_clipboard_round_trip_on_github_actions() {
        // never replace a developer's clipboard during a local test run
        if std::env::var("GITHUB_ACTIONS").as_deref() != Ok("true") {
            return;
        }

        // keep these together so parallel tests can't overwrite each other
        tauri::async_runtime::block_on(async {
            let board = clipboard().unwrap();
            let text = "OUTPUT α";
            copy_text(text.into()).await.unwrap();
            assert_eq!(board.get_text().unwrap(), text);

            let html = "<b>OUTPUT</b> α";
            copy_formatted(text.into(), html.into()).await.unwrap();
            assert_eq!(board.get_text().unwrap(), text);
            assert!(board.get_html().unwrap().contains(html));

            let rtf = r"{\rtf1\ansi\b OUTPUT\b0 \u945?}";
            copy_rtf(text.into(), rtf.into()).await.unwrap();
            assert_eq!(board.get_text().unwrap(), text);
            #[cfg(target_os = "macos")]
            let bytes = board.get_buffer("public.rtf").unwrap();
            #[cfg(target_os = "windows")]
            let bytes = board.get_buffer("Rich Text Format").unwrap();
            assert!(bytes.starts_with(rtf.as_bytes()));

            let bytes = include_bytes!("../icons/icon.png");
            let expected = RustImageData::from_bytes(bytes).unwrap();
            copy_image(STANDARD.encode(bytes)).await.unwrap();
            assert_eq!(board.get_image().unwrap().get_size(), expected.get_size());
            board.clear().unwrap();
        });
    }

    #[test]
    fn png_export_preserves_original_bytes() {
        let bytes = include_bytes!("../icons/icon.png");
        let export = Export::prepare(STANDARD.encode(bytes), Some("png"), false, false).unwrap();
        assert_eq!(export.bytes, bytes);
        assert_eq!(export.extension, "png");
    }

    #[test]
    fn malformed_images_and_unsupported_formats_are_rejected() {
        for encoded in ["%%%".to_owned(), STANDARD.encode(b"not an image")] {
            assert!(decode_png(encoded).is_err());
        }
        assert!(Export::prepare(String::new(), Some("exe"), false, false).is_err());
        assert!(Export::prepare(String::from("plain"), Some("rtf"), true, false).is_err());
    }

    #[test]
    fn oversized_image_dimensions_are_rejected_even_when_compressed() {
        let mut bytes = Cursor::new(Vec::new());
        DynamicImage::new_luma8(MAX_EDGE + 1, 1)
            .write_to(&mut bytes, ImageFormat::Png)
            .unwrap();
        assert!(decode_png(STANDARD.encode(bytes.into_inner())).is_err());
    }

    #[test]
    fn file_dialog_uses_a_leaf_name() {
        let export = Export::prepare(String::from("<p>α</p>"), Some("html"), true, false).unwrap();
        assert_eq!(export.bytes, "<p>α</p>".as_bytes());
        for name in [
            "..",
            "dir/document.html",
            "C:\\file.html",
            "NUL:stream.html",
            "a\0b.html",
            "CON.html",
            "LPT1.old.html",
            "com³.html",
            "aux .html",
            "a?.html",
            ".hidden.html",
            "file\u{202e}txt.html",
            "document.html.exe",
        ] {
            assert_eq!(export.suggested_name(name.into()), "Pseudocode.html");
        }
        assert_eq!(export.suggested_name("α.html".into()), "α.html");
        assert_eq!(export.suggested_name("catalog.HTML".into()), "catalog.HTML");
    }

    #[test]
    fn source_suggestions_keep_only_supported_extensions() {
        let export = Export::prepare(String::from("x"), Some("txt"), false, false).unwrap();
        for name in ["1.txt", "draft.PSC", "draft.2.pseudo", "代码.pseudocode"] {
            assert_eq!(export.suggested_name(name.into()), name);
        }
        assert_eq!(
            export.suggested_name("sample.html".into()),
            "Pseudocode.txt"
        );
    }

    #[test]
    fn text_cannot_be_silently_truncated_by_the_clipboard() {
        assert!(check_document("hello\0there").is_err());
        for format in ["txt", "html", "md", "rtf", "svg", "json", "tex"] {
            assert!(
                Export::prepare("{\\rtf1 hello\0there}".into(), Some(format), false, false)
                    .is_err()
            );
        }
    }

    #[test]
    fn text_and_archive_formats_preserve_the_supplied_bytes() {
        for kind in ["md", "tex", "svg"] {
            let text = "π ← 3";
            let export = Export::prepare(text.to_string(), Some(kind), false, false).unwrap();
            assert_eq!(export.extension, kind);
            assert_eq!(export.bytes, text.as_bytes());
        }
        for kind in ["docx", "zip"] {
            let data = b"PK\x03\x04\0\xff";
            let export = Export::prepare(STANDARD.encode(data), Some(kind), false, false).unwrap();
            assert_eq!(export.extension, kind);
            assert_eq!(export.bytes, data);
            assert!(Export::prepare(STANDARD.encode("text"), Some(kind), false, false).is_err());
        }
    }

    #[test]
    fn legacy_save_flags_still_select_the_right_format() {
        let rtf = String::from("{\\rtf1 Hello}\n");
        assert_eq!(
            Export::prepare(rtf, None, true, false).unwrap().extension,
            "rtf"
        );
        let rules = Export::prepare("{}".into(), None, false, true).unwrap();
        assert_eq!(rules.extension, "json");
        let source = Export::prepare("α".into(), None, false, false).unwrap();
        assert_eq!(source.extension, "txt");
    }
}
