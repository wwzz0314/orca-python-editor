import { build } from "esbuild";
import { mkdir } from "node:fs/promises";
await mkdir(".orca/tests", { recursive: true });
await build({
  stdin: {
    contents: `
      import assert from "node:assert/strict";
      import { EditorState } from "@codemirror/state";
      import { basicSetup } from "codemirror";
      import { foldEffect, foldedRanges, unfoldEffect } from "@codemirror/language";
      import { python } from "@codemirror/lang-python";
      import { unfoldForPosition } from "./editor/folding";
      import { colors, pythonWithHighlighting } from "./editor/appearance";
      let state = EditorState.create({doc: "def example():\\n    value = 1\\n    return value\\n", extensions: [basicSetup, python()]});
      const range = {from: state.doc.line(1).to, to: state.doc.line(3).to};
      state = state.update({effects: foldEffect.of(range)}).state;
      assert.equal(foldedRanges(state).size, 1);
      const effects = unfoldForPosition(state, state.doc.line(2).from + 4);
      assert.equal(effects.length, 1);
      assert.ok(effects[0].is(unfoldEffect));
      state = state.update({effects}).state;
      assert.equal(foldedRanges(state).size, 0);
      state = state.update({effects: foldEffect.of(range)}).state;
      assert.deepEqual(unfoldForPosition(state, 0), []);
      state = state.update({effects: unfoldEffect.of(range)}).state;
      assert.equal(foldedRanges(state).size, 0);
      for (const dark of [true, false]) assert.ok(EditorState.create({extensions: [colors(dark), pythonWithHighlighting()]}));
      console.log("PASS: folds and theme tokens");
    `,
    resolveDir: process.cwd(),
  },
  outfile: ".orca/tests/editor-theme-folding.mjs",
  bundle: true,
  platform: "node",
  format: "esm",
});
await import(
  new URL("../.orca/tests/editor-theme-folding.mjs", import.meta.url)
);
