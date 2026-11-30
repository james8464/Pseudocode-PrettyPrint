# Formatted clipboard checks

Use the same fixture on macOS, Windows and in the browser:

```text
IF ready THEN
    OUTPUT "α ← 😀 & <"
    
    RETURN
ENDIF
```

| Destination | Action | Expected |
| --- | --- | --- |
| Microsoft Word | Paste with **Keep Source Formatting** | Keyword colour and weight, monospace text, two indented lines, a blank line and the original Unicode |
| Apple Pages | Use ordinary **Paste** in a blank document | Same checks as Word |
| Google Docs | Use ordinary **Paste** in a blank document | Same checks as Word, especially indentation and the blank line |
| Plain-text editor | Use ordinary **Paste** | Exact source, including unresolved symbols and indentation |
| Rich-text editor | Open the **Export RTF** file | The same highlighting and source characters |

The automated browser check exercises the real clipboard and a rich-text paste
target. The three office apps are separate manual checks because they each
import clipboard HTML differently.

On macOS, Word and Pages both preserved keyword colour and weight, indentation,
a blank line, and Unicode when importing the HTML clipboard fixture. For Pages,
place the cursor inside a body paragraph to paste inline. With no text cursor,
Pages can place the formatted result in a text box. Google Docs requires an
authenticated session for direct verification.
