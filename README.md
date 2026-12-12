# Pseudocode PrettyPrint

## Install

- **Use it in your browser.** [Open Pseudocode PrettyPrint](https://pseudocode-prettyprint.onrender.com/).
- **Use it offline on Mac or Windows.** [Download PrettyPrint.html](https://github.com/james8464/Pseudocode-PrettyPrint/releases/latest/download/PrettyPrint.html) and open it in your browser. You can also select **Download offline** in the online editor.
- **Install on Windows 10 or 11 (64-bit).** [Download the Windows installer](https://github.com/james8464/Pseudocode-PrettyPrint/releases/latest/download/PseudocodePrettyPrint-Windows-x64.exe), run it, then open **Pseudocode PrettyPrint** from the Start menu. The installer is unsigned.

## Format and copy pseudocode

Paste or type in the **Pseudocode** pane, or select the **Open** folder icon to load a file. Use the menu in **Preview** to choose **Cambridge**, **OCR**, or **AQA**. Select **Example** to try the chosen dialect with sample code.

![Editor showing pseudocode on the left, its highlighted preview on the right, and Copy Formatted in the toolbar](docs/screenshots/editor.png)

Use the three view controls at the top to show the source, both panes, or the preview. Switch back to both panes to edit and see your changes together.

Select text in the source pane and choose **Copy Selection** to copy just that excerpt. For grayscale handouts, choose **High-contrast print** from **Output palette** before copying or exporting.

Select **Copy Formatted** to paste the highlighted text into a document. Select **Export RTF…** to download it as a formatted file. To save the original text, select the down arrow beside **Open**, or press **⌘S** on Mac or **Ctrl+S** on Windows.

## Create your own highlighting rules

Pick a base dialect, select **Rules…**, and give the rule set a name. Add identifiers beside their roles. Use the same spelling and capitalisation as your pseudocode. Select **Save rules** to apply the rule set and add it to the dialect menu.

![Highlighting rules dialog showing a rule set named Class rules, based on AQA](docs/screenshots/rules.png)

Use **Export…** in the rules dialog to save a rule file. On another device, open **Rules…**, select **Import…**, and review the rules before saving.

## Resume an unsaved draft

When you reopen the editor, select **Restore** to continue a saved draft or **Discard draft** to start fresh. Drafts are stored locally in the app or browser where you edit.

![Draft recovery dialog with Restore and Discard draft buttons](docs/screenshots/restore.png)

## Highlight another dialect with AI

In the Windows app, select the sparkle button for **AI Highlighting**. Choose OpenAI, Anthropic, or Google Gemini, enter your model ID and API key, then select **Highlight**. This sends your current pseudocode to the selected provider.

![AI Highlighting dialog with fields for provider, model ID, and API key](docs/screenshots/ai.png)

Select **Save AI rules…** to review and edit the suggested classifications. Once saved, the rules work offline. Editing the pseudocode clears the temporary AI preview.
