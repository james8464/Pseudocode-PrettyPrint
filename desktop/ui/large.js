import { createHighlighter, decodeRoles } from "./format.js";

export function appendRuns(fragment, runs) {
  for (const { role, text } of runs) {
    const part = document.createElement("span");
    part.className = "code-" + role;
    part.textContent = text;
    fragment.append(part);
  }
}

// keep plain text in offscreen blocks for native selection, wrapping and find
// only the visible blocks need individual nodes for each syntax colour
function renderBlocks(preview, text, codes) {
  const observer = new IntersectionObserver(
    (entries) => {
      for (const { target, isIntersecting } of entries) {
        if (!target.isConnected) continue;
        const start = Number(target.dataset.start);
        const end = Number(target.dataset.end);
        if (isIntersecting) {
          const fragment = document.createDocumentFragment();
          appendRuns(fragment, decodeRoles(text, codes, start, end));
          target.replaceChildren(fragment);
        } else if (target.firstElementChild) {
          target.textContent = text.slice(start, end);
        }
      }
    },
    { root: preview, rootMargin: "600px 200px" },
  );

  const fragment = document.createDocumentFragment();
  let start = 0;
  while (start < text.length) {
    const block = document.createElement("span");
    let end = Math.min(start + 2048, text.length);
    // avoid splitting an emoji across adjacent spans
    if (end < text.length && /[\ud800-\udbff]/.test(text[end - 1])) {
      end--;
    }
    block.dataset.start = start;
    block.dataset.end = end;
    block.textContent = text.slice(start, end);
    fragment.append(block);
    observer.observe(block);
    start = end;
  }
  if (text.endsWith("\n")) {
    fragment.append("\n");
  }
  const top = preview.scrollTop;
  const left = preview.scrollLeft;
  preview.replaceChildren(fragment);
  preview.scrollTop = top;
  preview.scrollLeft = left;
  return observer;
}

export function largePreview(preview) {
  let worker;
  let workerUrl;
  let active;
  let latest;
  let observer;
  let fallback;

  function finish(result) {
    if (latest === active) {
      observer?.disconnect();
      observer = renderBlocks(preview, active.text, result.codes);
      preview.removeAttribute("aria-busy");
      active.complete(result);
      latest = null;
    }
    active = null;
    if (latest) run();
  }

  function stopWorker() {
    if (worker) {
      worker.onmessage = null;
      worker.onerror = null;
      worker.terminate();
      worker = null;
    }
    if (workerUrl) {
      URL.revokeObjectURL(workerUrl);
      workerUrl = null;
    }
  }

  function runLocally() {
    stopWorker();
    fallback ??= createHighlighter();
    if (active) {
      finish(fallback(active.text, active.rules, active.dialect));
    }
  }

  function run() {
    active = latest;
    if (fallback) {
      runLocally();
      return;
    }
    try {
      if (!worker) {
        // the download embeds its own script so it never needs a network request
        if (typeof workerScript === "string") {
          workerUrl = URL.createObjectURL(new Blob([workerScript], { type: "text/javascript" }));
          worker = new Worker(workerUrl);
        } else {
          worker = new Worker("./formatter-worker.js", { type: "module" });
        }
        worker.onmessage = ({ data }) => finish(data);
        worker.onerror = runLocally;
      }
      const { text, rules, dialect } = active;
      worker.postMessage({ text, rules, dialect });
    } catch {
      // some webviews block blob workers when a local file opens
      runLocally();
    }
  }

  function close() {
    stopWorker();
    observer?.disconnect();
    observer = null;
    active = null;
    latest = null;
    fallback = null;
    preview.removeAttribute("aria-busy");
  }

  return {
    show(text, rules, dialect, complete) {
      // keep only one pending edit when the user types faster than the worker
      latest = { text, rules, dialect, complete };
      preview.setAttribute("aria-busy", "true");
      if (!active) run();
    },
    clear() {
      if (!latest && !observer) return;
      // release cached text as soon as a large document leaves the editor
      close();
      preview.replaceChildren();
    },
    close,
  };
}

const expectedScroll = new WeakMap();

export function syncEnabled() {
  return document.getElementById("sync-scroll")?.checked !== false;
}

export function syncPosition(from, to) {
  const range = from.scrollHeight - from.clientHeight;
  const target = to.scrollHeight - to.clientHeight;
  const next = range > 0 ? target * (from.scrollTop / range) : 0;
  if (Math.abs(to.scrollTop - next) > 0.5) {
    to.scrollTop = next;
    expectedScroll.set(to, to.scrollTop);
  }
}

export function linkScrolling(source, preview, sourceLines, previewLines) {
  function track(from, to, gutter) {
    from.addEventListener("scroll", () => {
      gutter.scrollTop = from.scrollTop;
      // don't bounce a programmatic scroll back into the other pane
      const previous = expectedScroll.get(from);
      expectedScroll.delete(from);
      if (from.scrollTop === previous || !to.clientHeight) return;
      if (syncEnabled()) syncPosition(from, to);
    });
  }
  track(source, preview, sourceLines);
  track(preview, source, previewLines);
  document.getElementById("sync-scroll")?.addEventListener("change", () => {
    if (syncEnabled()) syncPosition(source, preview);
  });
}
