import { smartLines } from "./smart.js";

const columnLimit = 10;
const stepLimit = 250;

// Keep the original line numbers. Reusing the editor's scanner avoids suggesting
// variables from a quoted example or the middle of a comment.
export function traceSource(text) {
  if (text.length > 48000) throw new Error("Use a shorter example (up to 48,000 characters).");
  const lines = [];
  const names = new Set();
  for (const { raw, code, line } of smartLines(text)) {
    const statement = code.trim();
    if (!statement) continue;
    lines.push({ line, raw });
    if (lines.length > 400) throw new Error("Use an example with at most 400 lines of code.");
    const declaration = /^(?:declare|constant|input|read)\s+([^:=←]+)/i.exec(statement);
    const assignment =
      /^(?:(?:set|for|for each)\s+)?([a-z_]\w*)\s*(?:\[.*?\]\s*)?(?:←|<-|:=|=(?!=)|\s+(?:to|in)\b)/i.exec(
        statement,
      );
    const list = declaration?.[1].split(",") ?? (assignment ? [assignment[1]] : []);
    for (const name of list.map((word) => word.trim())) {
      if (/^[a-z_]\w{0,31}$/i.test(name) && names.size < columnLimit) names.add(name);
    }
  }
  if (!lines.length) throw new Error("Enter some pseudocode first.");
  return { lines, names: [...names] };
}

export function traceColumns(text) {
  if (!text.trim()) return [];
  const names = text.split(",").map((word) => word.trim());
  if (names.length > columnLimit) throw new Error("Choose up to ten variables.");
  if (names.some((name) => !name || name.length > 32 || /[\t\r\n]/.test(name))) {
    throw new Error("Each variable needs a name of 1 to 32 characters.");
  }
  if (new Set(names).size < names.length) throw new Error("Use a different name for each column.");
  return names;
}

export function recordStep(sheet) {
  const { lines, names, index, rows, edits, output } = sheet;
  if (rows.length >= stepLimit)
    throw new Error("Export this table before starting another 250 steps.");
  const values = names.map((_, i) => edits[i] || rows.at(-1)?.values[i] || "");
  rows.push({ index, values, output });
  sheet.edits = names.map(() => "");
  sheet.output = "";
  sheet.index = Math.min(index + 1, lines.length - 1);
}

export function undoStep(sheet) {
  const row = sheet.rows.pop();
  if (!row) return;
  sheet.index = row.index;
  sheet.edits = row.values.map((value, i) => (value === sheet.rows.at(-1)?.values[i] ? "" : value));
  sheet.output = row.output;
}

function headings(sheet) {
  return ["Step", "Line", ...sheet.names, "Output"];
}

export function traceText(sheet, markdown) {
  const clean = (cell) => {
    const value = String(cell).replace(/[\r\n\t]/g, " ");
    if (markdown) {
      return value.replace(/[&<>|\x60*_~\[\]\\]/g, (ch) => "&#" + ch.charCodeAt(0) + ";");
    }
    // Avoid formulas in spreadsheets without altering negative numbers.
    return /^\s*[=+@-]/.test(value) && !/^[+-]?\d+(?:\.\d+)?$/.test(value) ? "'" + value : value;
  };
  const table = [headings(sheet)];
  if (markdown) table.push(table[0].map(() => "---"));
  sheet.rows.forEach((row, i) => {
    table.push([i + 1, sheet.lines[row.index].line, ...row.values, row.output]);
  });
  const rows = table.map((cells) =>
    markdown ? "| " + cells.map(clean).join(" | ") + " |" : cells.map(clean).join("\t"),
  );
  return rows.join("\n") + "\n";
}

export function setupTrace({ source, get, tabs, saveOutput }) {
  const sheets = new WeakMap();
  const node = (id) => get("trace-" + id);
  const dialog = get("trace");
  const message = (text) => (node("message").textContent = text);
  let sheet;

  function pick(index) {
    node("lines").children[sheet.index]?.setAttribute("aria-pressed", "false");
    sheet.index = index;
    const selected = node("lines").children[index];
    selected.setAttribute("aria-pressed", "true");
    selected.scrollIntoView({ block: "nearest" });
    node("add").textContent = "Record line " + sheet.lines[index].line;
  }

  function draw() {
    const head = document.createElement("tr");
    for (const name of headings(sheet)) {
      const th = document.createElement("th");
      th.textContent = name;
      th.scope = "col";
      head.append(th);
    }
    node("head").replaceChildren(head);
    const rows = sheet.rows.map(({ index, values, output }, i) => {
      const row = document.createElement("tr");
      for (const value of [i + 1, sheet.lines[index].line, ...values, output]) {
        row.insertCell().textContent = value;
      }
      return row;
    });
    node("body").replaceChildren(...rows);
    node("scroll").scrollTop = node("scroll").scrollHeight;
    node("columns").disabled = rows.length > 0;
    for (const id of ["copy", "save", "undo"]) node(id).disabled = !rows.length;
    node("output").value = sheet.output;
    node("values").replaceChildren(
      ...sheet.names.map((name, i) => {
        const label = document.createElement("label");
        label.textContent = name;
        const input = document.createElement("input");
        input.maxLength = 160;
        input.autocomplete = "off";
        input.value = sheet.edits[i];
        input.placeholder = sheet.rows.at(-1)?.values[i] || "";
        input.oninput = () => (sheet.edits[i] = input.value);
        label.append(input);
        return label;
      }),
    );
    pick(sheet.index);
    message(
      rows.length
        ? rows.length + (rows.length === 1 ? " step recorded." : " steps recorded.")
        : "You can change the columns before the first step.",
    );
  }

  function open(reset = false) {
    const tab = tabs.current();
    sheet = sheets.get(tab);
    if (reset || !sheet) {
      try {
        const info = traceSource(source.value);
        sheet = { ...info, source: source.value, index: 0, rows: [], edits: [], output: "" };
        sheets.set(tab, sheet);
      } catch (error) {
        if (!dialog.open) {
          node("lines").replaceChildren();
          dialog.querySelector(".trace-grid").hidden = true;
          node("scroll").hidden = true;
          for (const id of ["copy", "save", "reset"]) node(id).disabled = true;
          node("stale").hidden = true;
          dialog.showModal();
        }
        message(error.message);
        return;
      }
    }
    node("stale").hidden = source.value === sheet.source;
    dialog.querySelector(".trace-grid").hidden = false;
    node("scroll").hidden = node("reset").disabled = false;
    node("columns").value = sheet.names.join(", ");
    node("add").disabled = false;
    node("lines").replaceChildren(
      ...sheet.lines.map(({ line, raw }, i) => {
        const button = document.createElement("button");
        button.setAttribute("aria-pressed", "false");
        button.textContent = line.toString().padStart(3) + "  " + raw;
        button.onclick = () => pick(i);
        return button;
      }),
    );
    if (!dialog.open) dialog.showModal();
    draw();
  }

  function updateColumns() {
    try {
      const names = traceColumns(node("columns").value);
      if (node("add").disabled) message("You can change the columns before the first step.");
      if (names.join(",") !== sheet.names.join(",")) {
        sheet.edits = names.map((name) => sheet.edits[sheet.names.indexOf(name)] || "");
        sheet.names = names;
        draw();
      }
      node("add").disabled = false;
      return true;
    } catch (error) {
      node("add").disabled = true;
      message(error.message);
      return false;
    }
  }
  node("columns").oninput = updateColumns;
  node("output").oninput = () => (sheet.output = node("output").value);
  node("form").onsubmit = (event) => {
    event.preventDefault();
    if (!updateColumns()) return;
    try {
      recordStep(sheet);
      draw();
      (node("values").querySelector("input") ?? node("output")).focus();
    } catch (error) {
      message(error.message);
    }
  };
  node("undo").onclick = () => {
    if (
      (sheet.output || sheet.edits.some(Boolean)) &&
      !confirm("Replace the unfinished step with the last recorded one?")
    )
      return;
    undoStep(sheet);
    draw();
  };
  node("done").onclick = () => dialog.close();
  node("reset").onclick = () => {
    if (confirm("Clear this table and start again with the current source?")) open(true);
  };
  node("copy").onclick = async () => {
    try {
      await navigator.clipboard.writeText(traceText(sheet, false));
      message("Copied the table. Paste it into your spreadsheet.");
    } catch {
      message("Couldn’t access the clipboard. Try exporting Markdown.");
    }
  };
  node("save").onclick = async () => {
    try {
      if (await saveOutput("Trace.md", traceText(sheet, true), "md"))
        message("Exported the trace table.");
    } catch {
      message("Couldn’t save the trace table.");
    }
  };
  return () => open();
}
