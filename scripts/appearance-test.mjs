import { build } from "esbuild";
import { mkdir } from "node:fs/promises";
await mkdir(".orca/tests", { recursive: true });
await build({ stdin: { contents: `
  import assert from "node:assert/strict";
  import { EditorState } from "@codemirror/state";
  import { colors, theme, typography, fontExtensions, cssLineHeight } from "./editor/appearance";
  const state = EditorState.create({doc:"class Character:\\n    pass\\n",selection:{anchor:8},extensions:[theme.of(colors(false)), typography.of([])]});
  const dark = state.update({effects: theme.reconfigure(colors(true))}).state;
  assert.equal(dark.doc,state.doc); assert.equal(dark.selection.main.anchor,8);
  const font = dark.update({effects:typography.reconfigure(fontExtensions({fontFamily:"Mono",cssFontFamily:"Mono, monospace",fontSize:18,lineHeight:28,fontWeight:"400",fontLigatures:true,wordWrap:"on",minimap:false}))}).state;
  assert.equal(font.doc,state.doc); assert.equal(font.selection.main.anchor,8);
  assert.equal(cssLineHeight(0),"1.4"); assert.equal(cssLineHeight(26),"26px");
  console.log("PASS: light/dark and typography reconfiguration retain document and selection; automatic line height is nonzero.");
`, resolveDir: process.cwd() }, outfile: ".orca/tests/appearance.mjs", bundle: true, platform: "node", format: "esm" });
await import(new URL("../.orca/tests/appearance.mjs", import.meta.url));
