# Pseudocode PrettyPrint

## Install

[Open the browser editor](https://pseudocode-prettyprint.onrender.com/) to get started. For offline use, select **Download offline**, then open the downloaded `PrettyPrint.html` in Safari or another browser. The browser editor includes Cambridge, OCR and AQA highlighting, custom rules, draft recovery, formatted copy and RTF export.

The [GitHub desktop installers](https://github.com/james8464/Pseudocode-PrettyPrint/releases/latest) are currently at v2.0.1. They include Cambridge highlighting and AI highlighting. The editor instructions below describe the browser edition and the current desktop source.

| Computer | Installer | What to do |
| --- | --- | --- |
| Mac with Apple silicon, macOS 13 or later | [Download for Apple silicon](https://github.com/james8464/Pseudocode-PrettyPrint/releases/latest/download/PseudocodePrettyPrint-macOS-arm64.dmg) | Open the disk image and drag **Pseudocode PrettyPrint** to **Applications**. |
| Mac with an Intel processor, macOS 13 or later | [Download for Intel](https://github.com/james8464/Pseudocode-PrettyPrint/releases/latest/download/PseudocodePrettyPrint-macOS-x86_64.dmg) | Open the disk image and drag **Pseudocode PrettyPrint** to **Applications**. |
| Windows 10 or 11, 64-bit | [Download for Windows](https://github.com/james8464/Pseudocode-PrettyPrint/releases/latest/download/PseudocodePrettyPrint-Windows-x64.exe) | Run the installer, then open **Pseudocode PrettyPrint** from the Start menu. |

Replacing an older Mac version? Quit it before dragging the new version to **Applications**. Mac installers through v2.0.1 are not notarised. If macOS blocks one, leave it closed and use a notarised release when available. The Windows installer is unsigned.

## Use the app

1. Paste or type pseudocode in the left pane, or select **Open** to load a file. Use the dialect selector above the preview to choose Cambridge, OCR or AQA.
2. Select **Rules…** from a built-in dialect to create a rule set, or from a saved dialect to edit it. Saved rules match exact spelling and work offline.
3. Select **Copy Formatted** and paste into Word, Pages or Google Docs. Select **Export RTF** to save a formatted file instead.
4. To save the original pseudocode, press **⌘S** on Mac or **Ctrl+S** on Windows. If you close with unsaved text, you can restore or discard the local draft the next time you open the editor.

In the desktop app, select **AI Highlighting** to classify another dialect. Choose OpenAI, Anthropic or Google Gemini, enter your model ID and API key, then select **Highlight**. This sends your pseudocode to the selected provider and uses your key for that request only. If your version shows **Save AI rules…**, select it to review and reuse the classifications offline. Editing the text resets the temporary AI preview.
