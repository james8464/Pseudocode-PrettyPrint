# Pseudocode PrettyPrint

Turn pseudocode into highlighted text you can paste into documents. The macOS
and Windows apps share one interface and Rust/Tauri desktop code. Cambridge
highlighting runs offline. The Python command-line tool also remains available.

## Desktop app

Paste or open pseudocode to see the live preview. **Copy Formatted** copies
styled text with a plain-text fallback. **Export RTF** saves a document for
Word, Pages, and other rich-text editors.

Use **AI Highlighting** for other dialects. Choose OpenAI, Anthropic, or Google
Gemini, then enter a model ID and your key for that provider. The app sends
the current text to that provider only when you select **Highlight**. It
does not save the key or let a response replace your pseudocode. An edit
returns the preview to Cambridge highlighting.

| Action | macOS | Windows |
|--------|-------|---------|
| Open pseudocode | Cmd+O | Ctrl+O |
| Save pseudocode | Cmd+S | Ctrl+S |
| Export RTF | Cmd+E | Ctrl+E |
| Copy formatted text | Cmd+Shift+C | Ctrl+Shift+C |

## Download or build the desktop app

Installers are available from [Releases](https://github.com/james8464/Pseudocode-PrettyPrint/releases)
after a release is tagged. The [desktop builds workflow](https://github.com/james8464/Pseudocode-PrettyPrint/actions/workflows/release.yml)
also makes installers available for individual runs.

| Platform | Installer |
|----------|------|
| macOS 13+, Apple silicon | `PseudocodePrettyPrint-macOS-arm64.dmg` |
| macOS 13+, Intel | `PseudocodePrettyPrint-macOS-x86_64.dmg` |
| Windows, 64-bit with WebView2 | `PseudocodePrettyPrint-Windows-x64.exe` |

To build locally, install Node.js, stable Rust, and the [Tauri platform
prerequisites](https://v2.tauri.app/start/prerequisites/). Run these commands
from the repository root:

```sh
cd desktop
npm test
cargo test --manifest-path src-tauri/Cargo.toml
npx --yes @tauri-apps/cli@2 build --bundles dmg   # macOS
npx --yes @tauri-apps/cli@2 build --bundles nsis  # Windows
```

Build on the corresponding operating system. Installers are under
`desktop/src-tauri/target/release/bundle`. The packaging workflow produces
unsigned builds. Public distribution should use macOS Developer ID signing
and notarisation and a trusted Windows signing certificate.

For a browser preview of the interface without Rust, serve `desktop/ui`
over localhost. The browser preview supports formatting and export.
Provider requests and system file dialogs use the desktop host.

## Python CLI and original Tk interface

Python 3.10 or newer is required. To install the CLI and run the original
Tk interface from source:

```sh
python3 -m pip install -e .
pseudocode-prettyprint-gui
```

Tkinter is required for the original interface. The cross-platform desktop
installer is built from `desktop/`.

## Command line

```bash
python3 main.py < input.txt
python3 main.py input.txt
python3 main.py input.txt --stdout
python3 main.py input.txt -o report.rtf
pseudocode-prettyprint input.txt --force
```

| Option | Meaning |
|--------|---------|
| `input` | Input file; omit it to read from stdin |
| `-o`, `--output PATH` | Output file, or an output directory |
| `--stdout` | Write the RTF document to standard output |
| `--force` | Overwrite an existing output file |
| `--gui [input]` | Open the desktop app, optionally with a file |
| `--version` | Print the version |

By default, documents are written to `./outputs`. Existing files are never
overwritten: the next free numbered name is used
(`pretty_pseudocode.rtf`, `pretty_pseudocode_2.rtf`, ...). Use `--force` to
overwrite deliberately, or `--stdout` to write the RTF to standard output.
Input files must be UTF-8. Output is written atomically, and warnings are
printed to standard error.

## Customising colours

Colours are defined in `pseudocode_prettyprint/constants.py` in the `COLOURS`
dictionary. Each entry is a `(red, green, blue)` tuple of integers in the range
0-255. The RTF colour table and `\cfN` mapping are generated from this
dictionary, so editing a value there is sufficient. The desktop app's light
appearance uses the same palette; its dark palette lives in
`pseudocode_prettyprint/gui.py`.

## Supported syntax

### Keywords and built-ins

```text
AND, APPEND, ARRAY, ASC, BOOLEAN, BYREF, BYVAL, CALL, CASE, CHAR, CHR,
CLASS, CLOSEFILE, CONSTANT, DATE, DECLARE, DIV, ELSE, ENDCASE, ENDCLASS,
ENDFUNCTION, ENDIF, ENDPROCEDURE, ENDTYPE, ENDWHILE, EOF, FALSE, FOR,
FUNCTION, GETRECORD, IF, INHERITS, IMPORT, INPUT, INT, INTEGER, IS_NUM,
LCASE, LEFT, LENGTH, MID, MOD, NEW, NEXT, NOT, NUM_TO_STR, OPENFILE, OF,
OR, OTHERWISE, OUTPUT, PRINT, PROCEDURE, PRIVATE, PUBLIC, PUTRECORD,
RAND, READ, READFILE, REAL, REPEAT, RETURN, RETURNS, RIGHT, SEEK, STEP,
STRING, STR_TO_NUM, SUPER, THEN, TO, TRUE, TYPE, UCASE, UNTIL, WHILE,
WRITE, WRITEFILE
```

`END` is reserved as the interactive end-of-block marker and is not a
language keyword.

### Assignment

```pseudo
x ← 5
name ← "alice"
count ← count + 1
```

### Comments

Single-line comments use `//`:

```pseudo
// this is a comment
```

### Strings

Strings are delimited by double quotes. Straight and curly double quotes are
accepted:

```pseudo
PRINT "hello world"
message ← "enter your name: "
```

### Types

```pseudo
DECLARE x : INTEGER
DECLARE name : STRING
DECLARE is_valid : BOOLEAN
DECLARE price : REAL
DECLARE ch : CHAR
DECLARE today : DATE
```

### Operators

- arithmetic: `+`, `-`, `*`, `/`, `DIV`, `MOD`
- comparison: `=`, `<>`, `<`, `>`, `<=`, `>=`
- logical: `AND`, `OR`, `NOT`

### Syntax highlighting

| Element | Colour |
|---------|--------|
| keywords | bold purple |
| strings | red |
| calls / procedures | bold purple |
| members (after `.`) | blue |
| indices (after `.`) | dark blue |
| comments | grey |

Procedure, function, class and type names are found from declarations and from
`CALL`, `NEW` and `INHERITS`, rather than from capitalisation. Tabs are
rendered as RTF tab stops; non-BMP Unicode is encoded as surrogate pairs.
Unrecognised characters and malformed input produce diagnostics instead of
silently corrupting the output.

## Example

Input:

```pseudo
// calculate factorial
DECLARE n : INTEGER
DECLARE result : INTEGER

INPUT n
result ← 1
FOR i ← 1 TO n
    result ← result * i
NEXT i

OUTPUT result
```

## Development

Run the regression suite with either:

```bash
python3 -m unittest discover -s tests -v
# or
pytest
```

Lint, type-check and test:

```bash
python3 -m pip install -e ".[dev]"
ruff check .
mypy pseudocode_prettyprint
pytest
```

GUI tests that need a display are skipped automatically when no display is
available, so the suite still runs on headless CI.

The icon source is `packaging/make_icon.swift`. The app uses the same icon
artwork on both platforms.

## Licence

MIT. See [LICENSE](LICENSE).
