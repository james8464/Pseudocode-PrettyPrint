import { dialects } from "./dialects.js";
import { readLocal, writeLocal, sourceLimit } from "./workspace.js";

// keep offsets intact while checking code around strings and comments
export function* smartLines(text) {
  let inComment = false;
  let line = 0;
  let offset = 0;
  for (const raw of text.split("\n")) {
    let code = "";
    let quote = "";
    let commentAt = raw.length;
    let index = 0;
    let commentOnly = inComment;
    while (index < raw.length) {
      const char = raw[index];
      const pair = raw.slice(index, index + 2);
      if (inComment) {
        if (pair === "*/") {
          inComment = false;
          code += "  ";
          index += 2;
        } else {
          code += " ";
          index++;
        }
      } else if (quote) {
        if (char === "\\" && index + 1 < raw.length) {
          code += "  ";
          index += 2;
        } else {
          if (char === quote) quote = "";
          code += " ";
          index++;
        }
      } else if (pair === "//" || char === "#") {
        commentAt = index;
        index = raw.length;
      } else if (pair === "/*") {
        inComment = true;
        commentOnly = true;
        code += "  ";
        index += 2;
      } else {
        if (char === '"' || char === "'" || char === "“") quote = char === "“" ? "”" : char;
        code += quote ? " " : char;
        index++;
      }
    }
    line++;
    yield { raw, line, code, offset, quote, commentOnly, commentAt, inComment };
    offset += raw.length + 1;
  }
}

const smartHints = {
  cambridge: [
    [/^DECLARE\b/i, 5],
    [/\b(?:NEXT|BYREF|BYVAL|RETURNS|ENDPROCEDURE)\b/i, 2],
    [/←/, 1],
  ],
  ocr: [
    [/^(?:print\s*\(|switch\b|endswitch\b|elseif\b)/i, 4],
    [/^[\w.]+\s*=\s*input\(/i, 4],
    [/^for\s+\w+\s*=/i, 4],
    [/^next\b/i, 1],
  ],
  aqa: [
    [/^(?:ENDFOR|SUBROUTINE|ENDSUBROUTINE|ENDRECORD)\b/i, 5],
    [/\bRANDOM_INT\b/i, 3],
    [/←/, 1],
  ],
  apcsp: [
    [/^(?:display\s*\(|for\s+each\b|repeat\s+\d+\s+times\b)/i, 5],
    [/[{}]/, 1],
  ],
  ib: [
    [/^(?:end\s+loop|loop\b)/i, 5],
    [/^end\s+if\b/i, 2],
  ],
  structured: [
    [/^(?:SET\s+\w+\s+TO|PERFORM|END\s+FOR|BEGIN|COMPUTE)\b/i, 5],
    [/^DISPLAY\s+\w/i, 2],
  ],
};
export function detectSmartDialect(text) {
  const scores = Object.keys(smartHints).map((id) => ({ id, score: 0 }));
  // sample a bounded prefix and cap repeated clues
  const clues = new Set();
  for (const { code } of smartLines(text.slice(0, 48000))) {
    const statement = code.trim();
    if (!statement) continue;
    for (const entry of scores) {
      for (const [pattern, weight] of smartHints[entry.id]) {
        if (!clues.has(pattern) && pattern.test(statement)) {
          clues.add(pattern);
          entry.score += weight;
        }
      }
    }
  }
  scores.sort((left, right) => right.score - left.score);
  const [best, second] = scores;
  return best.score >= 3 && best.score - second.score >= 2 ? best.id : null;
}

function smartBlock(code, dialect) {
  const text = code.trim().toUpperCase();
  const [word] = text.split(/\s+/, 2);
  const closer = text.match(
    /^(END\s*(?:IF|FOR|WHILE|FUNCTION|PROCEDURE|RECORD|SUBROUTINE|CLASS|CASE|SWITCH|LOOP|TYPE)|END|NEXT|UNTIL|STOP)\b|^}/,
  );
  if (/^}\s*ELSE\s*\{$/.test(text)) return { middle: true };
  if (closer) return { close: closer[0].replace(/\s+/g, "") };
  if (word === "ELSE" || word === "ELSEIF") return { middle: true };
  if (text.endsWith("{")) return { open: "}" };
  if (dialect === "apcsp") return {};
  const endings = {
    IF: "ENDIF",
    WHILE: "ENDWHILE",
    FOR: "ENDFOR",
    CASE: "ENDCASE",
    SWITCH: "ENDSWITCH",
    FUNCTION: "ENDFUNCTION",
    PROCEDURE: "ENDPROCEDURE",
    REPEAT: "UNTIL",
    LOOP: "end loop",
    BEGIN: "END",
    START: "STOP",
    RECORD: "ENDRECORD",
    CLASS: "ENDCLASS",
    TYPE: "ENDTYPE",
    SUBROUTINE: "ENDSUBROUTINE",
  };
  let open = Object.hasOwn(endings, word) ? endings[word] : null;
  if (word === "IF" && /\bTHEN\s+\S/.test(text)) return {};
  if (word === "FOR" && (dialect === "cambridge" || dialect === "ocr")) {
    const variable = code.trim().match(/^for\s+(\w+)/i)?.[1];
    open = variable ? "NEXT " + variable : "NEXT";
  } else if (
    (dialect === "ib" || dialect === "structured") &&
    ["IF", "FOR", "WHILE"].includes(word)
  ) {
    open = "END " + word;
  }
  if (open && /^[a-z]/.test(code.trim())) open = open.toLowerCase();
  return { open };
}

function smartEnd(open) {
  return open
    .toUpperCase()
    .replace(/^NEXT\b.*/, "NEXT")
    .replace(/\s+/g, "");
}

export function smartIndent(text, dialect, unit) {
  let depth = 0;
  const result = [];
  for (const { raw, code, commentOnly } of smartLines(text)) {
    const block = smartBlock(code, dialect);
    if (block.close || block.middle) depth = Math.max(0, depth - 1);
    // cap malformed nesting before it turns a small file into megabytes of spaces
    result.push(raw.trim() && !commentOnly ? unit.repeat(depth) + raw.trimStart() : raw);
    if (block.open || block.middle) depth = Math.min(depth + 1, 60);
  }
  return result.join("\n");
}

export function smartCapitalise(text, dialect) {
  const keywords = dialects[dialect].keywords;
  const result = [];
  for (const { raw, code } of smartLines(text)) {
    let last = 0;
    let updated = "";
    for (const match of code.matchAll(/[\p{L}_][\p{L}\p{N}_]*/gu)) {
      const upper = match[0].toUpperCase();
      if (keywords.has(upper) && code[match.index - 1] !== ".") {
        updated += raw.slice(last, match.index) + upper;
        last = match.index + match[0].length;
      }
    }
    result.push(updated + raw.slice(last));
  }
  return result.join("\n");
}

export function smartDiagnostics(text, dialect, options) {
  const issues = [];
  const stack = [];
  const declared = new Map();
  const used = new Set();
  const assigned = new Map();
  const note = (row, message) => {
    if (issues.length < 100)
      issues.push({ line: row.line, start: row.offset, end: row.offset + row.raw.length, message });
  };
  let unclosed;
  for (const row of smartLines(text)) {
    const code = row.code.trim();
    if (options.syntax) {
      if (row.quote) note(row, "Unclosed quotation mark");
      if (row.inComment) unclosed ??= row;
      else unclosed = null;
      const block = smartBlock(code, dialect);
      if (block.open) stack.push({ row, expected: smartEnd(block.open), label: block.open });
      if (block.close) {
        if (stack.at(-1)?.expected === block.close) stack.pop();
        else note(row, "Unexpected " + block.close);
      }
      if (
        block.middle &&
        stack.at(-1)?.expected !== "ENDIF" &&
        stack.at(-1)?.expected !== "}" &&
        dialect !== "apcsp"
      )
        note(row, "ELSE without IF");
    }
    if (options.variables) {
      const declaration = /^(?:DECLARE|CONSTANT)\s+([^:=←]+)/i.exec(code);
      if (declaration) {
        for (const word of declaration[1].split(",")) {
          const name = word.trim();
          if (/^\w+$/.test(name)) declared.set(name, row);
        }
        continue;
      }
      const assignment =
        /^(?:INPUT\s+|SET\s+)?([a-z_]\w*)\s*(?:←|<[-]|=(?!=)|\s+TO\b)/i.exec(code) ??
        /^INPUT\s+(\w+)$/i.exec(code);
      if (assignment && !assigned.has(assignment[1])) assigned.set(assignment[1], row);
      for (const word of code.slice(assignment?.[0].length ?? 0).matchAll(/[a-z_]\w*/gi)) {
        used.add(word[0]);
      }
    }
  }
  if (unclosed) note(unclosed, "Unclosed block comment");
  for (const block of stack) note(block.row, "Missing " + block.label);
  for (const [name, row] of assigned) {
    if (!declared.has(name) && dialect === "cambridge") note(row, name + " may need a declaration");
  }
  for (const [name, row] of new Map([...assigned, ...declared])) {
    if (!used.has(name)) note(row, name + " may be unused");
  }
  return issues.sort((a, b) => a.line - b.line);
}

// translate only single statements with a clear equivalent
export function smartConvert(text, from, to) {
  let changes = 0;
  const result = [];
  const assign = { cambridge: "←", aqa: "←", ocr: "=", ib: "=", apcsp: "←" };
  for (const { raw, code, quote, commentAt, commentOnly } of smartLines(text)) {
    const statement = raw.slice(0, commentAt).trim();
    const indent = raw.length - raw.trimStart().length;
    let next = statement;
    if (
      !commentOnly &&
      !quote &&
      statement &&
      from !== to &&
      Object.hasOwn(smartHints, from) &&
      Object.hasOwn(smartHints, to)
    ) {
      const set =
        from === "structured"
          ? /^SET\s+(\w+)\s+TO\s+(.+)$/i.exec(statement)
          : /^(\w+)\s*(←|=)(?!=)\s*(.+)$/i.exec(statement);
      const output =
        /^(?:OUTPUT|DISPLAY)\s+(.+)$/i.exec(statement) ??
        /^(?:PRINT|DISPLAY)\s*\((.*)\)$/i.exec(statement);
      if (set && (from === "structured" || set[2] === assign[from])) {
        const expression = set.at(-1);
        next =
          to === "structured"
            ? "SET " + set[1] + " TO " + expression
            : [set[1], assign[to], expression].join(" ");
      } else if (output && !code.includes(",")) {
        const value = output[1];
        if (to === "ocr") next = "print(" + value + ")";
        else if (to === "apcsp") next = "DISPLAY(" + value + ")";
        else next = (to === "structured" ? "DISPLAY " : "OUTPUT ") + value;
      }
    }
    if (next !== statement) {
      changes++;
      result.push(raw.slice(0, indent) + next + raw.slice(indent + statement.length));
    } else result.push(raw);
  }
  return { text: result.join("\n"), changes };
}

const smartTemplates = {
  "Linear search": `DECLARE i, target : INTEGER
DECLARE found : BOOLEAN
INPUT target
found ← FALSE
FOR i ← 1 TO LENGTH(items)
    IF items[i] = target THEN
        found ← TRUE
    ENDIF
NEXT i
OUTPUT found`,
  "Bubble sort": `DECLARE pass, i, temp : INTEGER
FOR pass ← 1 TO LENGTH(items) - 1
    FOR i ← 1 TO LENGTH(items) - pass
        IF items[i] > items[i + 1] THEN
            temp ← items[i]
            items[i] ← items[i + 1]
            items[i + 1] ← temp
        ENDIF
    NEXT i
NEXT pass`,
  "Running total": `DECLARE total, i, value : INTEGER
total ← 0
FOR i ← 1 TO 5
    INPUT value
    total ← total + value
NEXT i
OUTPUT total`,
  "Euclidean algorithm": `DECLARE a, b, remainder : INTEGER
INPUT a
INPUT b
WHILE b <> 0 DO
    remainder ← a MOD b
    a ← b
    b ← remainder
ENDWHILE
OUTPUT a`,
};

export function setupSmart({ source, get, applyDialect, baseDialect, status, trace }) {
  const tools = document.createElement("dialog");
  tools.id = "smart-tools";
  tools.setAttribute("aria-labelledby", "smart-heading");
  tools.innerHTML = `
 <div class="smart-row"><h2 id="smart-heading">Editing tools</h2><button id="smart-done">Done</button></div>
 <fieldset><legend>Typing</legend>
 <div class="smart-row">
 <label><input id="smart-indent" type="checkbox"> Auto-indent</label>
 <label><input id="smart-complete" type="checkbox"> Close blocks</label>
 <label><input id="smart-caps" type="checkbox"> Uppercase on Enter</label>
 <label>Indent <select id="smart-width"><option value="2">2 spaces</option><option value="4">4 spaces</option><option value="8">8 spaces</option><option value="tab">Tab</option></select></label>
 </div>
 <div class="smart-row"><button id="smart-format">Fix indentation</button><button id="smart-case">Uppercase keywords</button></div></fieldset>
 <fieldset><legend>Convention</legend>
 <label><input id="smart-auto" type="checkbox"> Detect automatically while editing</label>
 <p id="smart-suggestion"></p>
 <div class="smart-row"><label>Convert to <select id="smart-target"></select></label><button id="smart-convert">Convert…</button></div>
 <p>Only simple assignments and output statements change. Review expressions and other syntax separately.</p></fieldset>
 <fieldset><legend>Check document</legend>
 <div class="smart-row"><label><input id="smart-syntax" type="checkbox"> Blocks and quotes</label><label><input id="smart-variables" type="checkbox"> Variable hints</label><button id="smart-check">Check</button></div>
 <p>Variable hints use a single document scope. Declaration checks apply to Cambridge.</p>
 <div id="smart-results" aria-live="polite"></div></fieldset>
 <div class="smart-row"><button id="smart-trace">Trace table…</button></div>
 <fieldset><legend>Algorithm templates</legend><div class="smart-row">
 <select id="smart-template" aria-label="Algorithm"></select><button id="smart-insert">Insert at cursor</button></div>
 <p>Cambridge examples. Search and sort assume an existing array named items.</p></fieldset>`;
  const search = document.createElement("dialog");
  search.id = "smart-search";
  search.setAttribute("aria-label", "Find and replace");
  search.innerHTML = `<div class="smart-row"><input id="smart-query" aria-label="Find" placeholder="Find"><button id="smart-prev">Previous</button><button id="smart-next">Next</button><button id="smart-close">Done</button></div>
 <div class="smart-row"><input id="smart-replacement" aria-label="Replacement" placeholder="Replace with"><button id="smart-replace">Replace</button><button id="smart-all">Replace all</button></div>
 <div class="smart-row"><label><input id="smart-match" type="checkbox"> Match case</label><span id="smart-count" role="status"></span></div>`;
  document.body.append(tools, search);
  const control = (id) => get("smart-" + id);
  const click = (id, fn) => control(id).addEventListener("click", fn);
  const key = "prettyprint.smart.v1";
  const preferences = readLocal(key) ?? {};
  const flags = ["indent", "complete", "caps", "syntax", "variables", "auto"];
  function remember() {
    const data = { width: control("width").value };
    for (const flag of flags) data[flag] = control(flag).checked;
    writeLocal(key, data);
  }
  for (const flag of flags) {
    control(flag).checked =
      flag === "syntax" ? preferences[flag] !== false : preferences[flag] === true;
    control(flag).addEventListener("change", remember);
  }
  control("width").value = ["2", "4", "8", "tab"].includes(preferences.width)
    ? preferences.width
    : "4";
  control("width").addEventListener("change", remember);
  function unit() {
    const value = control("width").value;
    return value === "tab" ? "\t" : " ".repeat(Number(value));
  }
  for (const id of Object.keys(smartHints))
    control("target").add(new Option(dialects[id].name, id));
  for (const name of Object.keys(smartTemplates)) control("template").add(new Option(name, name));

  function reveal(start, end) {
    if (document.body.dataset.view === "view")
      document.querySelector('[data-layout="split"]').click();
    source.focus();
    source.setSelectionRange(start, end);
    const height = parseFloat(getComputedStyle(source).lineHeight);
    source.scrollTop = Math.max(0, (source.value.slice(0, start).split("\n").length - 2) * height);
  }
  function edit(start, end, text) {
    if (source.value.length - (end - start) + text.length > sourceLimit) {
      status("This change exceeds the document size limit.", true);
      return false;
    }
    tools.close();
    if (document.body.dataset.view === "view")
      document.querySelector('[data-layout="split"]').click();
    source.focus();
    source.setSelectionRange(start, end);
    // prefer the browser's undo stack when it supports text insertion
    if (!document.execCommand?.("insertText", false, text)) {
      source.setRangeText(text, start, end, "end");
      source.dispatchEvent(new Event("input", { bubbles: true }));
    }
    return true;
  }
  function rewrite(text) {
    if (text === source.value) {
      tools.close();
      status("No changes needed");
      return true;
    }
    const position = source.selectionStart;
    if (!edit(0, source.value.length, text)) return false;
    reveal(position, position);
    return true;
  }
  click("format", () => rewrite(smartIndent(source.value, baseDialect(), unit())));
  click("case", () => rewrite(smartCapitalise(source.value, baseDialect())));
  click("insert", () => {
    const at = source.selectionStart;
    const before = at && source.value[at - 1] !== "\n" ? "\n" : "";
    const after = source.value[at] && source.value[at] !== "\n" ? "\n" : "";
    edit(at, at, before + smartTemplates[control("template").value] + after);
  });
  function disableAuto() {
    control("auto").checked = false;
    remember();
  }
  get("dialect").addEventListener("change", disableAuto);
  click("convert", () => {
    const target = control("target").value;
    const result = smartConvert(source.value, baseDialect(), target);
    if (!result.changes) {
      control("suggestion").textContent = "No compatible changes found.";
      return;
    }
    if (
      confirm(
        "Change " +
          result.changes +
          " line(s) and switch to " +
          dialects[target].name +
          "? Other syntax stays unchanged.",
      ) &&
      rewrite(result.text)
    ) {
      disableAuto();
      applyDialect(target);
    }
  });
  function check() {
    const box = control("results");
    if (!tools.open) open();
    const issues = smartDiagnostics(source.value, baseDialect(), {
      syntax: control("syntax").checked,
      variables: control("variables").checked,
    });
    box.textContent =
      issues.length >= 100
        ? "Showing the first 100 hints"
        : issues.length
          ? "Select a line to inspect it."
          : "No issues found in selected checks.";
    for (const issue of issues) {
      const item = document.createElement("button");
      item.textContent = "Line " + issue.line + " · " + issue.message;
      item.addEventListener("click", () => {
        tools.close();
        reveal(issue.start, issue.end);
      });
      box.append(item);
    }
    box.scrollIntoView({ block: "nearest" });
  }
  click("check", check);
  let timer;
  function detect() {
    if (!control("auto").checked || get("dialect").value.startsWith("saved:")) return;
    const id = detectSmartDialect(source.value);
    if (id && id !== baseDialect()) {
      applyDialect(id);
      status("Detected " + dialects[id].name);
    }
  }
  control("auto").addEventListener("change", detect);
  source.addEventListener("input", () => {
    clearTimeout(timer);
    if (control("auto").checked) timer = setTimeout(detect, 400);
  });
  source.addEventListener("keydown", (event) => {
    if (
      event.key !== "Enter" ||
      event.isComposing ||
      event.shiftKey ||
      event.metaKey ||
      event.ctrlKey ||
      event.altKey
    )
      return;
    const autoIndent = control("indent").checked || control("complete").checked;
    const autoCase = control("caps").checked;
    if (!autoIndent && !autoCase) return;
    const start = source.selectionStart;
    const text = source.value;
    const begin = start ? text.lastIndexOf("\n", start - 1) + 1 : 0;
    const line = text.slice(begin, start);
    const indent = line.match(/^\s*/)[0];
    const upper = autoCase ? smartCapitalise(line, baseDialect()) : line;
    const block = smartBlock(smartLines(upper).next().value.code, baseDialect());
    const replaceLine = upper !== line;
    const next =
      (replaceLine ? upper : "") +
      "\n" +
      (autoIndent ? indent + (block.open || block.middle ? unit() : "") : "");
    let suffix = "";
    if (control("complete").checked && block.open && !text.slice(start).trim()) {
      suffix = "\n" + indent + block.open;
    }
    event.preventDefault();
    const insertAt = replaceLine ? begin : start;
    if (edit(insertAt, source.selectionEnd, next + suffix))
      source.setSelectionRange(insertAt + next.length, insertAt + next.length);
  });

  function open() {
    search.close();
    control("results").replaceChildren();
    const detected = detectSmartDialect(source.value);
    control("suggestion").textContent =
      (detected ? "Likely " + dialects[detected].name + ". " : "No clear match. ") +
      "Choosing a dialect manually turns detection off.";
    control("target").value = baseDialect() === "ocr" ? "cambridge" : "ocr";
    tools.showModal();
  }
  click("done", () => tools.close());
  click("trace", () => {
    tools.close();
    trace();
  });

  const query = control("query");
  const replacement = control("replacement");
  function matches() {
    const escaped = query.value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    return new RegExp(escaped, control("match").checked ? "gu" : "giu");
  }
  function navigate(backwards = false) {
    if (!query.value) return query.focus();
    const text = source.value;
    const regex = matches();
    const focus = document.activeElement;
    let next;
    let last;
    let count = 0;
    let index = 0;
    for (const match of text.matchAll(regex)) {
      count++;
      last = match.index;
      if (
        backwards ? last < source.selectionStart : next === undefined && last >= source.selectionEnd
      ) {
        next = last;
        index = count;
      }
    }
    if (!count) {
      control("count").textContent = "No matches";
      return false;
    }
    if (next === undefined) {
      next = backwards ? last : text.search(regex);
      index = backwards ? count : 1;
    }
    reveal(next, next + query.value.length);
    control("count").textContent = index + " of " + count;
    focus.focus();
    return true;
  }
  function find() {
    tools.close();
    const selected = source.value.slice(source.selectionStart, source.selectionEnd);
    if (selected && !selected.includes("\n")) query.value = selected;
    control("count").textContent = "";
    search.show();
    query.select();
    query.focus();
  }
  click("next", () => navigate());
  click("prev", () => navigate(true));
  click("replace", () => {
    if (!query.value) return;
    const selected = source.value.slice(source.selectionStart, source.selectionEnd);
    if (selected.length === query.value.length && matches().test(selected)) {
      edit(source.selectionStart, source.selectionEnd, replacement.value);
    }
    navigate();
  });
  click("all", () => {
    if (!query.value) return;
    const text = source.value;
    const regex = matches();
    let count = 0;
    for (const match of text.matchAll(regex)) count++;
    if (!count) {
      control("count").textContent = "No matches";
      return;
    }
    if (text.length + count * (replacement.value.length - query.value.length) > sourceLimit) {
      control("count").textContent = "Replacement is too large";
      return;
    }
    if (rewrite(text.replace(regex, () => replacement.value)))
      control("count").textContent = "Replaced " + count;
  });
  click("close", () => {
    search.close();
    source.focus();
  });
  document.addEventListener("keydown", (event) => {
    if (search.open && event.key === "Escape") {
      search.close();
      source.focus();
    } else if (
      search.open &&
      search.contains(event.target) &&
      event.target.tagName === "INPUT" &&
      event.key === "Enter"
    ) {
      event.preventDefault();
      navigate(event.shiftKey);
    } else if (
      (event.metaKey || event.ctrlKey) &&
      event.key.toLowerCase() === "f" &&
      !document.querySelector("dialog[open]:modal")
    ) {
      event.preventDefault();
      find();
    }
  });
  return { open, find, detect, check, trace };
}
