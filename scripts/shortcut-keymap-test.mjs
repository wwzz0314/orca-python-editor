import { build } from "esbuild";
import { mkdir } from "node:fs/promises";
await mkdir(".orca/tests", { recursive: true });
await build({
  stdin: {
    contents: `
    import assert from "node:assert/strict";
    import { EditorState, Compartment } from "@codemirror/state";
    import { keymap } from "@codemirror/view";
    import { defaultKeybindings, shortcutActions } from "./src/keybindings";
    import { shortcutKeymap } from "./editor/shortcuts";
    const compartment = new Compartment(), executed = [];
    let state = EditorState.create({doc:"example",selection:{anchor:3},extensions:[compartment.of(shortcutKeymap(defaultKeybindings,(id)=>executed.push(id),"win32"))]});
    const bindings = state.facet(keymap).flat();
    assert.deepEqual(bindings.map(item=>item.key),["F12","Shift-F12","Ctrl-Shift-o","F2","Ctrl-Alt-f","Alt-Enter"]);
    for (const binding of bindings) assert.equal(binding.run({}),true);
    assert.deepEqual(executed,shortcutActions.map(item=>item.id));
    const document = state.doc;
    state = state.update({effects:compartment.reconfigure(shortcutKeymap({...defaultKeybindings,definition:"Mod+Shift+K"},()=>{},"win32"))}).state;
    assert.equal(state.doc,document); assert.equal(state.selection.main.head,3);
    assert.ok(!state.facet(keymap).flat().some(binding=>binding.key==="F12"));
    assert.ok(state.facet(keymap).flat().some(binding=>binding.key==="Ctrl-Shift-k"));
    console.log("PASS: default and custom keymaps retain document and selection; all six handlers dispatch correctly.");
  `,
    resolveDir: process.cwd(),
  },
  outfile: ".orca/tests/shortcut-keymap.mjs",
  bundle: true,
  platform: "node",
  format: "esm",
});
await import(new URL("../.orca/tests/shortcut-keymap.mjs", import.meta.url));
