// Read-only end-to-end LSP checks against the user's navigation fixture.
import { build } from "esbuild";
import { readFile, mkdir, writeFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import path from "node:path";
import assert from "node:assert/strict";
import { pathToFileURL } from "node:url";
const root = process.argv[2];
if (!root) throw new Error("Usage: node scripts/integration.mjs <workspace-root> [fixture-root]");
await mkdir(".orca/integration", { recursive: true });
await build({
  entryPoints: ["src/lsp.ts"],
  outfile: ".orca/integration/lsp.mjs",
  bundle: true,
  format: "esm",
  platform: "node",
});
const { LspClient } = await import(
  pathToFileURL(path.resolve(".orca/integration/lsp.mjs"))
);
const file = path.join(process.argv[3] || root, "python_demo/navigation.py"),
  text = await readFile(file, "utf8"),
  before = createHash("sha256").update(text).digest("hex");
const messages = [],
  client = new LspClient(root, (method, params) =>
    messages.push({ method, params }),
  );
const uri = pathToFileURL(file).href;
const at = (needle, occurrence = 0) => {
  let n = -1;
  for (let i = 0; i <= occurrence; i++) n = text.indexOf(needle, n + 1);
  assert.ok(n >= 0, needle);
  const pre = text.slice(0, n);
  return {
    line: pre.split("\n").length - 1,
    character: pre.length - (pre.lastIndexOf("\n") + 1),
  };
};
const request = (method, params = {}) =>
  client.request("textDocument/" + method, {
    textDocument: { uri },
    ...params,
  });
const output = {
  root,
  pyright: "",
  checks: [],
  diagnostics: [],
  capabilities: {},
};
try {
  await client.sync(file, text);
  output.capabilities = client.capabilities;
  for (const [symbol, target] of [
    ["Character", "models.py"],
    ["spawn", "service.py"],
    ["run_battle", "navigation.py"],
  ]) {
    const position =
      symbol === "Character"
        ? at("Character", 2)
        : symbol === "spawn"
          ? at("spawn(hero_name)")
          : at("run_battle()");
    const result = await request("definition", { position });
    assert.ok(result.length, symbol + " definition missing");
    const row = result.find((r) =>
      (r.uri || r.targetUri).endsWith("/" + target),
    );
    assert.ok(row, symbol + " target incorrect: " + JSON.stringify(result));
    output.checks.push({ feature: "definition", symbol, position, result });
  }
  const hover = await request("hover", { position: at("Character", 2) });
  assert.ok(hover && JSON.stringify(hover).includes("Character"));
  assert.ok(!JSON.stringify(hover).includes("Unknown"));
  output.checks.push({ feature: "hover", result: hover });
  const symbols = await request("documentSymbol");
  assert.ok(symbols.some((s) => s.name === "run_battle"));
  output.checks.push({ feature: "outline", result: symbols });
  const refs = await request("references", {
    position: at("spawn(hero_name)"),
    context: { includeDeclaration: true },
  });
  assert.ok(refs?.some((r) => r.uri.endsWith("/service.py")));
  output.checks.push({ feature: "references", count: refs.length });
  const partial = text + "\nCha";
  await client.sync(file, partial);
  const completion = await request("completion", {
    position: { line: partial.split("\n").length - 1, character: 3 },
    context: { triggerKind: 1 },
  });
  assert.ok((completion?.items || completion)?.length);
  output.checks.push({
    feature: "completion",
    count: (completion.items || completion).length,
  });
  await client.sync(file, text);
  const rename = await request("rename", {
    position: at("run_battle()"),
    newName: "run_battle_preview_only",
  });
  assert.ok(rename.changes || rename.documentChanges);
  output.checks.push({ feature: "rename-preview", result: rename });
  await client.sync(
    file,
    text + '\nfixture_invalid_type: int = "diagnostic probe"\n',
  );
  await new Promise((resolve, reject) => {
    const deadline = setTimeout(() => {
      clearInterval(poll);
      reject(new Error("No publishDiagnostics for invalid type"));
    }, 15000);
    const poll = setInterval(() => {
      const d = messages
        .filter((m) => m.method === "textDocument/publishDiagnostics")
        .at(-1);
      if (d?.params.diagnostics.some((d) => d.message.includes("int"))) {
        clearInterval(poll);
        clearTimeout(deadline);
        resolve();
      }
    }, 100);
    deadline.unref();
  });
  output.diagnostics = messages
    .filter((m) => m.method === "textDocument/publishDiagnostics")
    .at(-1).params.diagnostics;
  output.checks.push({
    feature: "diagnostics",
    count: output.diagnostics.length,
  });
  await client.sync(file, text);
  assert.equal(
    createHash("sha256")
      .update(await readFile(file))
      .digest("hex"),
    before,
  );
  output.fixtureUnchanged = true;
  output.success = true;
} catch (error) {
  output.success = false;
  output.error = String(error);
  process.exitCode = 1;
} finally {
  client.dispose();
  await mkdir("reports", { recursive: true });
  await writeFile("reports/integration.json", JSON.stringify(output, null, 2));
  console.log(JSON.stringify(output, null, 2));
}
