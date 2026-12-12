import { build } from "esbuild";
import { mkdir } from "node:fs/promises";
import { pathToFileURL } from "node:url";
import path from "node:path";
import assert from "node:assert/strict";
import { EditorState } from "@codemirror/state";
import { undo, history } from "@codemirror/commands";
await mkdir(".orca/b-tests", { recursive: true });
const out = `.orca/b-tests/completion-${process.pid}.mjs`;
await build({
  entryPoints: ["editor/completion.ts"],
  outfile: out,
  bundle: true,
  packages: "external",
  platform: "node",
  format: "esm",
});
const { applyCompletion, signatureParams } = await import(
  pathToFileURL(path.resolve(out))
);
const edit = (line, start, end, newText) => ({
  range: { start: { line, character: start }, end: { line, character: end } },
  newText,
});
let state = EditorState.create({
  doc: "# header\nCha",
  extensions: [history()],
});
const view = {
  get state() {
    return state;
  },
  dispatch(tr) {
    state = tr.state;
  },
};
const mode = process.argv[2];
if (mode === "imports") {
  applyCompletion(
    view,
    { label: "Character" },
    {
      label: "Character",
      textEdit: {
        range: {
          start: { line: 1, character: 0 },
          end: { line: 1, character: 3 },
        },
        newText: "Character",
      },
      additionalTextEdits: [edit(0, 0, 0, "from models import Character\n")],
    },
    9,
    12,
  );
  assert.equal(
    state.doc.toString(),
    "from models import Character\n# header\nCharacter",
  );
  assert.ok(undo(view));
  assert.equal(state.doc.toString(), "# header\nCha");
  state = EditorState.create({
    doc: "# h\r\nCha",
    extensions: [EditorState.lineSeparator.of("\r\n")],
  });
  applyCompletion(
    view,
    { label: "Character" },
    {
      label: "Character",
      additionalTextEdits: [edit(0, 0, 0, "from models import Character\n")],
    },
    4,
    7,
  );
  assert.equal(
    state.sliceDoc(),
    "from models import Character\r\n# h\r\nCharacter",
  );
  assert.equal(state.doc.lines, 3);
}
if (mode === "snippets") {
  state = EditorState.create({ doc: "sp", extensions: [history()] });
  applyCompletion(
    view,
    { label: "spawn" },
    {
      label: "spawn",
      insertTextFormat: 2,
      insertText: "spawn(${1:name}, $2)$0",
      additionalTextEdits: [],
    },
    0,
    2,
  );
  assert.equal(state.doc.toString(), "spawn(name, )");
  assert.equal(
    state.sliceDoc(state.selection.main.from, state.selection.main.to),
    "name",
  );
  assert.ok(undo(view));
  assert.equal(state.doc.toString(), "sp");
  state = EditorState.create({ doc: "# h\nsp" });
  applyCompletion(
    view,
    { label: "spawn" },
    {
      label: "spawn",
      insertTextFormat: 2,
      insertText: "spawn(${1:name})$0",
      additionalTextEdits: [edit(0, 0, 0, "from service import spawn\n")],
    },
    4,
    6,
  );
  assert.equal(
    state.doc.toString(),
    "from service import spawn\n# h\nspawn(name)",
  );
  assert.equal(
    state.sliceDoc(state.selection.main.from, state.selection.main.to),
    "name",
  );
}
if (mode === "signature") {
  assert.deepEqual(signatureParams({ line: 2, character: 7 }, ",", true), {
    position: { line: 2, character: 7 },
    context: { triggerKind: 2, triggerCharacter: ",", isRetrigger: true },
  });
  assert.deepEqual(signatureParams({ line: 0, character: 1 }), {
    position: { line: 0, character: 1 },
    context: { triggerKind: 1, isRetrigger: false },
  });
}
console.log(mode + " passed");
