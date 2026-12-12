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

Select text in the source pane and choose **Copy Selection** to copy just that excerpt. For grayscale handouts, choose **High-contrast print** from the **Colour** menu before copying or exporting.

Select **Copy Formatted** to paste the highlighted text into a document. Select **Export RTF** to download it as a formatted file. To save the original text, select the down arrow beside **Open**, or press **⌘S** on Mac or **Ctrl+S** on Windows.

For long documents, the preview shows the first 120,000 characters. **Copy Formatted** and **Export RTF** use the complete document.

## Create your own highlighting rules

Pick a base dialect, select **Rules…**, and give the rule set a name. Add identifiers beside their roles. Use the same spelling and capitalisation as your pseudocode. Select **Save rules** to apply the rule set and add it to the dialect menu.

![Highlighting rules dialog showing a rule set named Class rules, based on AQA](docs/screenshots/rules.png)

Use **Export…** in the rules dialog to save a rule file. On another device, open **Rules…**, select **Import…**, and review the rules before saving.

## Resume an unsaved draft

When you reopen the editor, select **Restore** to continue a saved draft or **Discard draft** to start fresh. Drafts are stored locally in the app or browser where you edit.

![Draft recovery dialog with Restore and Discard draft buttons](docs/screenshots/restore.png)
