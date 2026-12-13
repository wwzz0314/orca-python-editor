import { test, assert } from "orca/testing";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";

test("the configured fold gutter supports fold/unfold and navigation reveals a folded destination", () => {
  const output = execFileSync(
    process.execPath,
    ["scripts/editor-theme-folding-test.mjs"],
    { encoding: "utf8" },
  );
  assert.ok(output.includes("PASS: folds and theme tokens"));
  const appearance = readFileSync("editor/appearance.ts", "utf8");
  assert.ok(appearance.includes("lightSyntax"));
  assert.ok(appearance.includes("darkSyntax"));
});
