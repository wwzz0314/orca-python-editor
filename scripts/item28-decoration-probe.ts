import assert from "node:assert/strict";
import { EditorState } from "@codemirror/state";
import {
  lspDecorations,
  lspDecorationField,
  refreshDecorations,
  InlayWidget,
} from "../editor/decorations";
import { defaults } from "../src/settings";
import { colors } from "../editor/appearance";
let settings = { ...defaults },
  controller: any,
  refresh!: () => Promise<void>;
const pending: {
  kind: string;
  signal: AbortSignal;
  resolve: (value: any) => void;
}[] = [];
let calls = 0;
const extensions = lspDecorations({
  settings: () => settings,
  connected: () => true,
  register: (callback) => {
    refresh = callback;
  },
  request: (kind, _text, signal) => {
    calls++;
    return new Promise((resolve, reject) => {
      pending.push({ kind, signal, resolve });
      signal.addEventListener("abort", () => reject(new Error("cancelled")), {
        once: true,
      });
    });
  },
  unsupported: (_kind, message) => {
    throw new Error(message);
  },
});
const view: any = {
  state: EditorState.create({
    doc: "value = f(1)",
    extensions: [extensions[0], colors(false)],
  }),
  dispatch(spec: any) {
    const tr = this.state.update(spec);
    this.state = tr.state;
    controller?.update({ docChanged: tr.docChanged, transactions: [tr] });
  },
};
controller = (extensions[1] as any).create(view);
const reply = (p: (typeof pending)[number]) =>
  p.resolve(
    p.kind === "semantic"
      ? {
          result: { data: [0, 0, 5, 0, 0] },
          legend: { tokenTypes: ["parameter"], tokenModifiers: [] },
        }
      : {
          result: [
            { label: ": int", kind: 1, position: { line: 0, character: 5 } },
          ],
        },
  );
let job = refresh();
assert.equal(calls, 2);
pending.splice(0).forEach(reply);
await job;
assert.equal(view.state.field(lspDecorationField).semantic.size, 1);
assert.equal(view.state.field(lspDecorationField).inlay.size, 1);
view.dispatch({ changes: { from: 0, insert: "x" } });
assert.equal(view.state.field(lspDecorationField).inlay.size, 0);
job = refresh();
const old = pending.splice(0);
view.dispatch({ changes: { from: 0, insert: "y" } });
assert.ok(old.every((p) => p.signal.aborted));
old.forEach(reply);
await job;
assert.equal(view.state.field(lspDecorationField).semantic.size, 0);
settings = { ...settings, inlayHints: false };
view.dispatch({ effects: refreshDecorations.of(null) });
const before = calls;
job = refresh();
assert.equal(calls - before, 1);
assert.equal(pending[0]?.kind, "semantic");
pending.splice(0).forEach(reply);
await job;
assert.equal(view.state.field(lspDecorationField).inlay.size, 0);
// The widget creates text, so labels cannot execute HTML or capture mouse input.
const dom: any = {
  className: "",
  textContent: "",
  attributes: {},
  setAttribute(key: string, value: string) {
    this.attributes[key] = value;
  },
};
(globalThis as any).document = { createElement: () => dom };
new InlayWidget({
  pos: 0,
  text: "<script>alert(1)</script>",
  kind: 1,
  paddingLeft: false,
  paddingRight: false,
}).toDOM();
assert.equal(dom.textContent, "<script>alert(1)</script>");
assert.equal(dom.attributes["aria-hidden"], "true");
view.dispatch({
  changes: { from: 0, to: view.state.doc.length, insert: "#x\n".repeat(5001) },
});
const last = calls;
await refresh();
assert.equal(calls, last);
controller.destroy();
console.log(
  "PASS: real CodeMirror decoration state, light palette, type widgets, stale/aborted responses, immediate settings clear, no disabled/large-document requests, safe label DOM.",
);
