import { build } from "esbuild";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { execFileSync } from "node:child_process";
import assert from "node:assert/strict";
await mkdir(".orca/memory", { recursive: true });
await build({ stdin: { contents: 'export {LspClient} from "./src/lsp"; export {RootPool} from "./src/pool";', resolveDir: process.cwd() }, outfile: ".orca/memory/core.mjs", bundle: true, format: "esm", platform: "node" });
const { LspClient, RootPool } = await import(pathToFileURL(path.resolve(".orca/memory/core.mjs")));
const pool = new RootPool(2, 180000);
const messages = [];
const snapshot = (label) => {
  const processes = JSON.parse(execFileSync("powershell.exe", ["-NoProfile", "-Command", 'Get-CimInstance Win32_Process | Where-Object { $_.Name -eq "node.exe" -or $_.Name -eq "cmd.exe" } | Select-Object ProcessId,ParentProcessId,WorkingSetSize,CommandLine | ConvertTo-Json -Depth 3'], { encoding: "utf8", windowsHide: true }));
  const rows = pool.roots().map(root => {
    const shell = pool.peek(root).pid;
    const descendants = processes.filter(p => p.ProcessId === shell || p.ParentProcessId === shell);
    return { root, shellPid: shell, processes: descendants, rssBytes: descendants.reduce((n,p) => n + Number(p.WorkingSetSize), 0) };
  });
  return { label, rootCount: rows.length, rssBytes: rows.reduce((n,p) => n + p.rssBytes, 0), roots: rows, harnessMemory: process.memoryUsage() };
};
const result = { samples: [], success: false };
try {
  const roots = [];
  for (const name of ["alpha", "beta", "gamma"]) {
    const root = path.resolve(".orca/memory/" + name); roots.push(root);
    await mkdir(root, { recursive: true });
    const file = path.join(root, "sample.py");
    const text = "class Character:\n    hp: int = 100\n\nhero = Character()\n";
    await writeFile(file, text);
    const client = pool.acquire(root, () => new LspClient(root, (method,data) => messages.push({method,data}))).value;
    await client.sync(file, text);
    const definition = await client.request("textDocument/definition", { textDocument: { uri: pathToFileURL(file).href }, position: { line: 3, character: 10 } });
    assert.ok(definition.length);
    result.samples.push(snapshot(name === "alpha" ? "single-root" : name === "beta" ? "two-roots" : "third-root-LRU"));
  }
  assert.equal(pool.roots().length, 2); assert.ok(!pool.roots().includes(roots[0]));
  const revived = pool.acquire(roots[0], () => new LspClient(roots[0], (method,data) => messages.push({method,data}))).value;
  await revived.sync(path.join(roots[0], "sample.py"), "class Character:\n    hp: int = 100\n\nhero = Character()\n");
  result.samples.push(snapshot("return-to-first-root"));
  result.success = true;
} finally {
  pool.clear();
  result.messages = messages.filter(m => m.method === "error");
  await writeFile("reports/memory.json", JSON.stringify(result,null,2));
  console.log(JSON.stringify(result,null,2));
}
