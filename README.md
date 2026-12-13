# Pseudocode PrettyPrint

## Install

- **Use it in your browser.** [Open Pseudocode PrettyPrint](https://pseudocode-prettyprint.onrender.com/).
- **Use it offline on Mac or Windows.** [Download PrettyPrint.html](https://github.com/james8464/Pseudocode-PrettyPrint/releases/latest/download/PrettyPrint.html) and open it in your browser. You can also select **Download offline** in the online editor.
- **Install on Windows 10 or 11 (64-bit).** [Download the Windows installer](https://github.com/james8464/Pseudocode-PrettyPrint/releases/latest/download/PseudocodePrettyPrint-Windows-x64.exe), run it, then open **Pseudocode PrettyPrint** from the Start menu. The installer is unsigned.

## Format and copy pseudocode

Paste or type in the **Pseudocode** pane, or select the **Open** folder icon to load a file. Use the menu in **Preview** to choose **Cambridge**, **OCR**, **AQA**, **AP CSP**, **IB**, or **Structured English**. Select **Example** to try the chosen dialect with sample code.

![Editor showing pseudocode on the left, its highlighted preview on the right, and Copy Formatted in the toolbar](docs/screenshots/editor.png)

Choose the convention used by your course. For example, AP CSP highlights `FOR EACH` and `DISPLAY`, IB recognises `loop … end loop`, and Structured English recognises `SET … TO`. Switching conventions keeps your own text intact. All highlighting runs locally.

Choose **Source**, **Split** or **Preview** in the toolbar. In Split view, drag the divider to give either pane more space. Double-click it to restore equal widths. You can also focus the divider with Tab, resize with the arrow keys and reset with Enter.

Turn on **Wrap lines** to fit long lines to the pane. Turn it off to see line numbers again.

## Choose a theme

Use the palette menu next to **Customise…** to switch between PrettyPrint, Codex, Cursor, GitHub Light or Dark, Vercel, Xcode Light or Dark, Nord, Solar Light and High-contrast print. These are locally defined styles inspired by the named editors.

Choose **Customise…**, give your theme a name and click a colour swatch to change it. Adjust the font, size, spacing and tab width. Fonts use the ones installed on your device. Check **Export background** to keep the preview background, or clear it for a transparent PNG.

![Customising colours and typography with a live sample](docs/screenshots/themes.png)

Select **Save theme** to keep your theme in this browser or app. Open a saved theme with **Customise…** to update it, duplicate it or delete it.

## Copy or export

Use the arrow beside **Copy** or **Export** to choose a format. Then click the main part of the button. The editor remembers both choices independently.

| To use your code in… | Choose |
| --- | --- |
| A document or email | Copy Formatted for styled HTML, or Copy RTF in the desktop app |
| A slide or chat | Copy Image or Export PNG |
| A website | Copy HTML code for the markup, or Export HTML for a web page |
| A text editor | Copy Text or Export TXT |
| A word processor | Export RTF in any edition |

**RTF code** copies the raw file contents as text. For formatted pasting in a browser, use **Copy Formatted**. If your browser blocks clipboard access, export a file instead.

Select text in the source pane and choose **Copy Selection** to copy just that excerpt in the chosen format. For a large image, copy smaller sections. Text exports include the complete document even when the preview stops at 120,000 characters.

To save the original source, select the down arrow beside **Open**, or press **⌘S** on Mac or **Ctrl+S** on Windows.

## Create your own highlighting rules

Pick a base dialect, select **Rules…**, and give the rule set a name. Add identifiers beside their roles. Use the same spelling and capitalisation as your pseudocode. Select **Save rules** to apply the rule set and add it to the dialect menu.

![Highlighting rules dialog showing a rule set named Class rules, based on AQA](docs/screenshots/rules.png)

Use **Export…** in the rules dialog to save a rule file. On another device, open **Rules…**, select **Import…**, and review the rules before saving.

## Resume an unsaved draft

When you reopen the editor, select **Restore** to continue a saved draft or **Discard draft** to start fresh. Drafts are stored locally in the app or browser where you edit.

![Draft recovery dialog with Restore and Discard draft buttons](docs/screenshots/restore.png)
