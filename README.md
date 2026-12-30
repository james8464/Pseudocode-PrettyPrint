# Pseudocode PrettyPrint

I made PrettyPrint for the point where the pseudocode is finished and you still have to get it into a report looking the way it did in the editor.

[Open PrettyPrint](https://pseudocode-prettyprint.onrender.com/), paste a few lines, choose your course’s convention and click **Copy Formatted**. If you’re trying to work out why a loop gives the wrong answer, the [trace table](#trace-a-loop) lets you step through it by hand.

[Editing tools](#edit-and-check-code) · [Offline versions](#install-or-open) · [Colours and fonts](#choose-colours-and-fonts) · [Sharing](#share-your-work)

## Install or open

- **Browser**  [Open PrettyPrint](https://pseudocode-prettyprint.onrender.com/). To install it, use **File → Add to Dock** in Safari on Mac, or the install option in Chrome or Edge. Open it online once before working offline.
- **Offline file**  [Download PrettyPrint.html](https://github.com/james8464/Pseudocode-PrettyPrint/releases/latest/download/PrettyPrint.html) and open it in your browser on Mac or Windows.
- **Windows desktop**  [Download the installer](https://github.com/james8464/Pseudocode-PrettyPrint/releases/latest/download/PseudocodePrettyPrint-Windows-x64.exe) for 64-bit Windows 10 or 11. The installer is unsigned.

## Format and copy

Paste pseudocode on the left, drag in a UTF-8 text file or click the folder icon to open one. Choose a convention in **Preview** and select **Copy Formatted**. Paste into your document to keep the highlighting.

![Source and highlighted preview with the convention menu and Copy Formatted button](docs/screenshots/editor.png)

Choose **Source**, **Split** or **Preview** to change the layout. Drag the divider to resize. Double-click to reset, or focus it with Tab and use the arrow keys and Enter. Turn on **Wrap lines** for long lines.

For a report, select an excerpt or leave the selection empty for the whole document. Press **⇧⌘C** on Mac or **Ctrl+Shift+C** on Windows to **Copy for report**. This always copies styled text and leaves your chosen copy format in place.

To save the original source, press **⌘S** on Mac or **Ctrl+S** on Windows.

## Edit and check code

Click **•••** beside Save or press **⌘K** on Mac or **Ctrl+K** on Windows. Search for a command, then press Enter. Choose **Editing tools and templates** for indentation, block completion, keyword capitalisation, examples and checks. Use **⌘F** or **Ctrl+F** to find and replace.

![Editing tools with optional typing assistance, dialect detection and checks](docs/screenshots/tools.png)

Click the line and column display or press **⌘G** or **Ctrl+G** to jump to a line. Enter a range such as `15-32` to select those lines. Choose **Copy Selection** to copy in the current format, or press **⇧⌘E** or **Ctrl+Shift+E** to **Export selection**.

![Selecting lines 4 through 9 in the Go to line dialog](docs/screenshots/lines.png)

Choose Cambridge, OCR, AQA, AP CSP, IB or Structured English manually, or turn on automatic detection. Detection runs locally. Selecting a convention yourself turns detection off.

Conversion only changes supported assignments and output statements. Review the rest before submitting your work. Variable hints assume one scope. Missing declaration hints apply to Cambridge.

For custom keywords, select a base convention, open **Rules…**, name the set and enter identifiers next to each role. Match spelling and capitalisation exactly. Select **Save rules**. Use **Import…** and **Export…** to share rule files.

![Custom highlighting rules for a class](docs/screenshots/rules.png)

## Trace a loop

To follow a loop one step at a time, open **••• → Trace table** and try this example.

```text
total ← 0
FOR i ← 1 TO 2
    total ← total + i
NEXT i
OUTPUT total
```

PrettyPrint suggests `total` and `i`. You can change the column names before recording the first step. Enter `0` for `total` and press Enter. On line 2, enter `1` for `i` and leave `total` blank to carry it forward. Click a line to repeat it or skip a branch.

The table below records the changes and the final output.

| Step | Line | total | i | Output |
| ---- | ---- | ----- | - | ------ |
| 1 | 1 | 0 | | |
| 2 | 2 | 0 | 1 | |
| 3 | 3 | 1 | 1 | |
| 4 | 4 | 1 | 2 | |
| 5 | 3 | 3 | 2 | |
| 6 | 5 | 3 | 2 | 3 |

**Undo step** puts the values back in the form. **Copy for spreadsheet** and **Export Markdown** save your work outside the editor. Each tab keeps its own table until you close it or reload. If you edit the source, you can still export the earlier trace before starting again.

This is a manual exercise. You decide which line runs and what the values should be. The table accepts ten variables, 250 steps and examples up to 400 code lines or 48,000 characters.

## Choose colours and fonts

Open **Customise… → Gallery** to try a preset or choose separate light and dark themes with **Follow system appearance**.

![Theme gallery with light and dark presets](docs/screenshots/gallery.png)

Choose **Back** to edit the colours, font, spacing, tab width and emphasis for each role. Fonts depend on what’s installed on your device. Give the theme a name and choose **Save theme**. Use **Export…** and **Import…** to move a theme between devices.

## Share your work

Use the arrows beside **Copy** and **Export** to choose formats independently. Click the main button to use your selection.

| For | Choose |
| --- | --- |
| Documents and email | Copy Formatted, or Copy RTF in the desktop app |
| Word processors | Export DOCX or RTF |
| Slides and images | Copy Image or export PNG or SVG |
| Printing or PDF | Print / Save PDF, then select your printer or PDF destination |
| Web pages | Export HTML or copy HTML code |
| Notes and typesetting | Export Markdown, plain text or LaTeX for XeLaTeX or LuaLaTeX |

If your document shows RTF commands, you copied **RTF code**. Choose **••• → Copy for report** and paste again with formatting enabled. If the browser blocks clipboard access, export a file instead.

Use the [clipboard example](docs/clipboard-checks.md) to check that indentation, blank lines and symbols survive the paste.

Open **••• → Image settings and preview** to choose a background, frame, title, padding, corner radius, scale and line numbers. Select **Apply**, then export. Set **Lines per PNG** to split a long example across slides, or leave it blank for automatic sizing. Multiple pages download as a ZIP of numbered images. For very long files, use smaller selections or a document format.

![Image preview with a gradient, title, window frame and numbered lines](docs/screenshots/images.png)

## Manage documents and settings

Open **••• → New tab** or drop multiple files into the editor. Open files up to 2 MB. Each window saves its own draft on this device. If you see a recovery prompt, select the draft you want and choose **Restore** to reopen its tabs. **New document** keeps the draft for later. **Discard draft** deletes the selected copy. Save important work to a file before closing.

![Restore unsaved work prompt](docs/screenshots/restore.png)

Search **•••** for **Recent** to reopen local snapshots or clear them. These copies do not track later changes on disk. **Settings** lets you disable recent file storage, adjust print margins and zoom, toggle synchronised scrolling and line numbers, increase contrast or reduce motion. On desktop you can opt into daily GitHub update checks.

Use **••• → Toggle focus mode** to hide controls. Press Escape to return.
