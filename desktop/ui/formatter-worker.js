import { createHighlighter } from "./format.js";

const highlight = createHighlighter();

self.onmessage = ({ data }) => {
  const result = highlight(data.text, data.rules, data.dialect);
  self.postMessage(result, [result.codes.buffer]);
};
