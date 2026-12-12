import { build } from "esbuild";
import { mkdir } from "node:fs/promises";

await mkdir(".orca/tests", { recursive: true });
await build({
  stdin: {
    contents: `
import assert from "node:assert/strict";
import { writeFile } from "node:fs/promises";
import path from "node:path";
import { EditorState } from "@codemirror/state";
import { tags } from "@lezer/highlight";
import { highlightingFor } from "@codemirror/language";
import { pythonLanguage } from "@codemirror/lang-python";
import { colors } from "./editor/appearance";
import { renderHover } from "./editor/hover";
import { hoverContentBlocks } from "./editor/hover-model";
import { LspClient } from "./src/lsp";
import { findPyright } from "./src/launch";
import { uri } from "./src/paths";

// A DOM contract probe: exercise the real renderer without adding a DOM
// dependency. innerHTML is deliberately forbidden. Layout needs manual review.
class Node {
  children = [];
  className = "";
  constructor(tag, value = "") { this.tag = tag; this.value = value; }
  append(...children) { this.children.push(...children); }
  set textContent(value) { this.children = []; this.value = value; }
  get textContent() { return this.value + this.children.map(child => child.textContent).join(""); }
  set innerHTML(_) { throw new Error("Unsafe HTML sink"); }
}
globalThis.document = {
  createElement: tag => new Node(tag),
  createTextNode: value => new Node("#text", value),
};
const descendants = node => [node, ...node.children.flatMap(descendants)];
const byTag = (node, tag) => descendants(node).filter(child => child.tag === tag);
const root = process.cwd();
const file = path.join(root, ".orca/tests/hover-fixture.py");
const source = 'class Character:\\n    """A minimal game character."""\\n    def __init__(self, name: str):\\n        self.name = name\\n\\nhero = Character("Ada")\\n';
await writeFile(file, source);
const executable = process.env.HOVER_LANGSERVER || findPyright();
console.log("LANGUAGE SERVER: " + executable);
const client = new LspClient(root, () => {}, executable);
let response;
try {
  await client.ready;
  await client.sync(file, source);
  response = await client.request("textDocument/hover", {
    textDocument: { uri: uri(file) }, position: { line: 5, character: 10 },
  });
} finally { client.dispose(); }
assert.equal(response?.contents?.kind, "markdown", "Server should honor Markdown-first hover capability");
assert.ok(hoverContentBlocks(response.contents).some(block => block.kind === "code" && block.language === "python"));
assert.ok(response.contents.value.includes("A minimal game character."));
await writeFile(path.join(root, ".orca/tests/hover-response.json"), JSON.stringify(response, null, 2));
console.log("LIVE HOVER: " + JSON.stringify(response));
const results = [];
for (const dark of [false, true]) {
  const view = { state: EditorState.create({ extensions: colors(dark) }) };
  const dom = renderHover(view, response.contents);
  assert.equal(dom.className, "py-hover py-hover-markdown");
  assert.equal(byTag(dom, "pre").length, 1);
  assert.ok(byTag(dom, "p").some(node => node.textContent.includes("A minimal game character.")));
  const spans = byTag(dom, "span");
  const keyword = highlightingFor(view.state, [tags.keyword], pythonLanguage.parser.topNode);
  const type = highlightingFor(view.state, [tags.typeName], pythonLanguage.parser.topNode);
  assert.ok(keyword && type && keyword !== type);
  assert.ok(spans.some(node => node.textContent === "class" && node.className === keyword));
  assert.ok(spans.some(node => node.textContent === "Character" && node.className === type));
  const rich = renderHover(view, { kind: "markdown", value: "**Bold** and *italic* and __strong__ and _em_ and \\x60code\\x60\\n\\n- first\\n- second\\n\\n<img src=x onerror=alert(1)>\\n\\n~~~sql\\nSELECT '<script>'\\n~~~" });
  assert.equal(byTag(rich, "strong").length, 2);
  assert.equal(byTag(rich, "em").length, 2);
  assert.equal(byTag(rich, "li").length, 2);
  assert.equal(byTag(rich, "img").length, 0);
  assert.equal(byTag(rich, "script").length, 0);
  assert.equal(byTag(byTag(rich, "pre")[0], "span").length, 0);
  const alias = renderHover(view, { language: "py", value: "class Character: ..." });
  assert.ok(byTag(alias, "span").some(node => node.textContent === "Character" && node.className === type));
  const plainValue = "\\x60\\x60\\x60python\\n**literal** <img src=x>\\n\\x60\\x60\\x60";
  const plain = renderHover(view, { kind: "plaintext", value: plainValue });
  assert.equal(plain.textContent, plainValue);
  assert.equal(byTag(plain, "pre").length, 0);
  assert.equal(byTag(plain, "strong").length, 0);
  assert.equal(byTag(plain, "img").length, 0);
  results.push({ theme: dark ? "dark" : "light", codeBlocks: byTag(dom, "pre").length, coloredSpans: spans.length, classKeyword: keyword, className: type, paragraphs: byTag(dom, "p").length, strong: 2, emphasis: 2, listItems: 2, htmlElements: 0, unknownLanguageColoredSpans: 0, plaintextLiteral: true });
}
console.log("DOM PROBE: " + JSON.stringify(results));
console.log("PASS: live Pyright Markdown, active light/dark Highlighter classes, py alias, rich prose, unknown language, literal HTML and plaintext fallback.");
`,
    resolveDir: process.cwd(),
  },
  outfile: ".orca/tests/hover.mjs",
  bundle: true,
  platform: "node",
  format: "esm",
});
await import(new URL("../.orca/tests/hover.mjs", import.meta.url));
