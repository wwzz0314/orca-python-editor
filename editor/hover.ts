import { pythonLanguage } from "@codemirror/lang-python";
import { highlightingFor } from "@codemirror/language";
import { highlightTree } from "@lezer/highlight";
import type { EditorView } from "@codemirror/view";

import { hoverBlocks } from "./hover-model";

export function renderHover(view: EditorView, markdown: string): HTMLElement {
  const dom = document.createElement("div");
  dom.className = "py-hover";
  for (const block of hoverBlocks(markdown)) {
    if (block.kind === "text") {
      const prose = document.createElement("div");
      let end = 0;
      for (const match of block.text.matchAll(/`([^`\n]+)`/g)) {
        prose.append(
          document.createTextNode(block.text.slice(end, match.index)),
        );
        const inline = document.createElement("code");
        inline.textContent = match[1];
        prose.append(inline);
        end = match.index! + match[0].length;
      }
      prose.append(document.createTextNode(block.text.slice(end)));
      dom.append(prose);
      continue;
    }
    const pre = document.createElement("pre");
    const code = document.createElement("code");
    pre.append(code);
    dom.append(pre);
    if (block.language !== "python" && block.language !== "py") {
      code.textContent = block.text;
      continue;
    }
    let end = 0;
    // highlightingFor resolves tags to the classes of the active theme.
    const highlighter = {
      style: (tags: Parameters<typeof highlightingFor>[1]) =>
        highlightingFor(view.state, tags, pythonLanguage.parser.topNode),
    };
    highlightTree(
      pythonLanguage.parser.parse(block.text),
      highlighter,
      (from, to, classes) => {
        code.append(document.createTextNode(block.text.slice(end, from)));
        const span = document.createElement("span");
        span.className = classes;
        span.textContent = block.text.slice(from, to);
        code.append(span);
        end = to;
      },
    );
    code.append(document.createTextNode(block.text.slice(end)));
  }
  return dom;
}
