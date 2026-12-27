# Changelog

## 3.1.0

- Added a manual trace table with variable suggestions, repeatable steps and spreadsheet and Markdown exports.
- Added a line and range picker, selection exports and a dedicated command for copying styled text into reports.
- Added configurable page lengths for PNG exports and improved Word and LaTeX spacing.
- Separated draft recovery by window and kept support for drafts from 3.0.
- Reused declaration analysis across edits, decoded only the selected spans in highlighted large files and released idle formatter workers.
- Restricted browser scripts, separated desktop window permissions and tightened file, clipboard and SVG validation.
- Moved desktop file operations and image decoding off the asynchronous executor and updated native dependencies.

## 3.0.0

- Replaced the preview cutoff with background, incremental highlighting and visible syntax blocks.
- Added optional editing assistance, local convention detection, checks and algorithm templates.
- Added a theme gallery, per-role styling, theme exchange and separate light and dark preferences.
- Added image previews, multi-page PNG archives, SVG, Word, Markdown, LaTeX and print-to-PDF.
- Added tabs, draft recovery across tabs, recent files, drag and drop and offline web installation.
- Added searchable commands, native menus and settings, keyboard controls and optional release checks.

## 2.5.0

- Added 11 theme presets and a live editor for saving, duplicating and deleting custom themes.
- Added separate copy and export menus with PNG, HTML, rich text and plain text options.
- Reduced formatter memory use, validated theme settings and bounded image decoding.
- Added native clipboard round-trip checks and browser tests for saved themes and exports.

## 2.4.0

- Added a resizable split view with keyboard controls and a double-click reset.
- Updated the toolbar, document controls, dialogs and light and dark appearances.
- Improved compact layouts and made room for long line numbers.

## 2.3.0

- Added AP CSP, IB and Structured English alongside Cambridge, OCR and AQA.
- Removed AI highlighting, provider requests and key entry. Existing saved rules still work.
- Enabled formatted copy and RTF export for documents beyond the live preview limit.

## 2.2.0

- Redesigned the editor, toolbar and dialogs across desktop and browser editions.
- Added formatted copying for selected text and a high-contrast greyscale
  palette for clipboard and RTF output.
- Added JSON import and export for sharing highlighting rules between devices.
- Reused unchanged preview content when editing large documents.

## 2.1.0

- Added Cambridge, OCR and AQA presets, custom highlighting rules, and local
  draft recovery to the desktop and browser editions.
- Added review and offline reuse of AI classifications to the desktop app.
- Improved rich clipboard output for indentation, line breaks and Unicode.
- Published a browser editor and a standalone HTML download.

## 1.2.0

### Added

- Native desktop app for macOS and Windows with a live syntax-highlighted
  preview.
- Light and dark appearances, adjustable text size, word wrap, find, recent
  files, a warnings viewer, and a syntax guide.
- Save the pseudocode source as UTF-8, or export the highlighted RTF, and copy
  RTF markup to the clipboard.
- Unsaved-change protection when opening another file or closing the window.
- `pseudocode-prettyprint-gui` console entry point, `python -m
  pseudocode_prettyprint.gui`, and a `--gui` flag on the command-line tool.
- Persistent per-user settings for theme, text size, window geometry, and
  recent files.
- GitHub Actions release workflow producing `.dmg` builds for Apple silicon
  and Intel Macs, and a Windows `.zip`.

### Changed

- Syntax classification now lives in `highlight.py` and is shared by the RTF
  renderer and the desktop preview, so the two cannot drift apart.
- The version is now 1.2.0.

## 1.1.0

- Added `pyproject.toml`, console entry point, `py.typed`, MIT licence, and
  multi-version CI.
- Renamed the `core` package to `pseudocode_prettyprint`.
- Added the command-line interface, UTF-8 input, atomic output, and
  non-overwriting file names.
- Added the regression suite, ruff and mypy configuration, and the rewritten
  README.

## 1.0.0

- Initial RTF renderer with syntax highlighting, interactive mode, and
  colour-table generation.
