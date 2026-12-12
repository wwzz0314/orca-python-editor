import { pythonLanguage } from "@codemirror/lang-python";
import { highlightingFor } from "@codemirror/language";
import { highlightTree, styleTags, tags } from "@lezer/highlight";
import type { EditorView } from "@codemirror/view";

import { hoverContentBlocks, hoverInline } from "./hover-model";

// Match the editor's type-name tags so class names use the active type color.
const hoverPython = pythonLanguage.configure({
  props: [
    styleTags({
      "TypeDef/VariableName TypeDef/MemberExpression/PropertyName":
        tags.typeName,
    }),
  ],
});

function appendInline(parent: HTMLElement, text: string) {
  const append = (
    target: HTMLElement,
    nodes: ReturnType<typeof hoverInline>,
  ) => {
    for (const node of nodes) {
      if (node.kind === "text")
        target.append(document.createTextNode(node.text));
      else {
        const child = document.createElement(node.kind);
        if ("children" in node) append(child, node.children);
        else child.textContent = node.text;
        target.append(child);
      }
    }
  };
  append(parent, hoverInline(text));
}

export function renderHover(view: EditorView, contents: unknown): HTMLElement {
  const dom = document.createElement("div");
  dom.className = "py-hover py-hover-markdown";
  for (const block of hoverContentBlocks(contents)) {
    if (block.kind === "rule") {
      dom.append(document.createElement("hr"));
      continue;
    }
    if (block.kind === "list") {
      const list = document.createElement("ul");
      for (const text of block.items) {
        const item = document.createElement("li");
        appendInline(item, text);
        list.append(item);
      }
      dom.append(list);
      continue;
    }
    if (block.kind === "text" || block.kind === "plaintext") {
      const prose = document.createElement(block.kind === "text" ? "p" : "div");
      if (block.kind === "plaintext") {
        prose.className = "py-hover-plaintext";
        prose.textContent = block.text;
      } else appendInline(prose, block.text);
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
        highlightingFor(view.state, tags, hoverPython.parser.topNode),
    };
    highlightTree(
      hoverPython.parser.parse(block.text),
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
