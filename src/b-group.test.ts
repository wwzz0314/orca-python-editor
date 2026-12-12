import { test, assert, mockHost, mount } from "orca/testing";
import * as panel from "./panel";
import {
  mkdtemp,
  writeFile,
  readFile,
  rm,
  readdir,
  chmod,
  symlink,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import {
  normalizeWorkspaceEdit,
  applyTextEdits,
  prepareWorkspaceEdit,
  commitWorkspaceEdit,
  assertSaved,
} from "./workspaceEdit";
import { uri } from "./paths";
import { findRuff, ruffArgs, formatWithRuff } from "./ruff";
import { Problems } from "./problems";
const edit = (line: number, start: number, end: number, newText: string) => ({
  range: { start: { line, character: start }, end: { line, character: end } },
  newText,
});
async function fixture(run: (root: string) => Promise<void>) {
  const root = await mkdtemp(path.join(tmpdir(), "orca-python-b-test-"));
  try {
    await run(root);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
}
test("workspace edits normalize documentChanges and merge/deduplicate changes", () => {
  const file = path.join(tmpdir(), "a.py"),
    e = edit(0, 0, 3, "new");
  const groups = normalizeWorkspaceEdit({
    changes: { [uri(file)]: [e] },
    documentChanges: [
      {
        textDocument: { uri: uri(file), version: null },
        edits: [e, edit(1, 0, 3, "new")],
      },
    ],
  });
  assert.equal(groups.length, 1);
  assert.equal(groups[0]?.edits.length, 2);
  assert.throws(
    () =>
      normalizeWorkspaceEdit({
        documentChanges: [{ kind: "create", uri: uri(file) }],
      }),
    /file operations/,
  );
  assert.throws(
    () =>
      normalizeWorkspaceEdit({ changes: { "https://example.test/a.py": [e] } }),
    /outside/,
  );
});
test("UTF-16 descending edits preserve CRLF and BOM and reject overlaps and invalid ranges", () => {
  const original = "\uFEFFold = '😀'; old\r\nold\r\n";
  assert.equal(
    applyTextEdits(original, [
      edit(0, 0, 3, "longer"),
      edit(1, 0, 3, "longer"),
      edit(0, 12, 15, "longer"),
    ]),
    "\uFEFFlonger = '😀'; longer\r\nlonger\r\n",
  );
  assert.equal(
    applyTextEdits("old\r\n", [edit(0, 0, 3, "one\ntwo")]),
    "one\r\ntwo\r\n",
  );
  assert.throws(
    () => applyTextEdits("abc", [edit(0, 0, 2, "x"), edit(0, 1, 3, "y")]),
    /Overlapping/,
  );
  assert.throws(() => applyTextEdits("😀", [edit(0, 1, 2, "x")]), /UTF-16/);
  assert.throws(() => applyTextEdits("abc", [edit(2, 0, 1, "x")]), /UTF-16/);
});
test("rename writes two temporary fixture files atomically with BOM and EOL intact", async () =>
  fixture(async (root) => {
    const a = path.join(root, "a.py"),
      b = path.join(root, "b.py");
    await writeFile(a, "\uFEFFold\r\n");
    await writeFile(b, "old\n");
    const groups = normalizeWorkspaceEdit({
      documentChanges: [a, b].map((file) => ({
        textDocument: { uri: uri(file), version: null },
        edits: [edit(0, 0, 3, "renamed")],
      })),
    });
    const drafts = [{ path: a, text: "old\n" }];
    const files = await prepareWorkspaceEdit(root, groups, drafts);
    await commitWorkspaceEdit(root, files, () => drafts);
    assert.equal(await readFile(a, "utf8"), "\uFEFFrenamed\r\n");
    assert.equal(await readFile(b, "utf8"), "renamed\n");
    assert.deepEqual((await readdir(root)).sort(), ["a.py", "b.py"]);
  }));
test("rename refuses unsaved drafts at preflight and immediately before commit", async () =>
  fixture(async (root) => {
    const file = path.join(root, "a.py");
    await writeFile(file, "old\n");
    const groups = [{ path: file, edits: [edit(0, 0, 3, "new")] }];
    assert.throws(
      () => assertSaved(file, "old\n", [{ path: file, text: "draft" }]),
      /unsaved/,
    );
    let error = "";
    try {
      await prepareWorkspaceEdit(root, groups, [{ path: file, text: "draft" }]);
    } catch (e) {
      error = String(e);
    }
    assert.ok(error.includes("unsaved"));
    const prepared = await prepareWorkspaceEdit(root, groups);
    try {
      await commitWorkspaceEdit(root, prepared, () => [
        { path: file, text: "latest draft" },
      ]);
    } catch (e) {
      error = String(e);
    }
    assert.ok(error.includes("unsaved"));
    assert.equal(await readFile(file, "utf8"), "old\n");
  }));
test("rename rolls back earlier writes if a later atomic replacement fails", async () =>
  fixture(async (root) => {
    const a = path.join(root, "a.py"),
      b = path.join(root, "b.py");
    await writeFile(a, "old");
    await writeFile(b, "old");
    const prepared = await prepareWorkspaceEdit(
      root,
      [a, b].map((file) => ({ path: file, edits: [edit(0, 0, 3, "new")] })),
    );
    const { rename } = await import("node:fs/promises");
    let count = 0,
      message = "";
    try {
      await commitWorkspaceEdit(
        root,
        prepared,
        () => [],
        "en",
        async (from, to) => {
          if (++count === 2) throw new Error("fixture locked file");
          return rename(from, to);
        },
      );
    } catch (e) {
      message = String(e);
    }
    assert.ok(message.includes("fixture locked"));
    assert.equal(await readFile(a, "utf8"), "old");
    assert.equal(await readFile(b, "utf8"), "old");
    assert.deepEqual((await readdir(root)).sort(), ["a.py", "b.py"]);
  }));
test("rename rejects outside paths, readonly files, links and stale previews", async () =>
  fixture(async (root) => {
    const file = path.join(root, "a.py");
    await writeFile(file, "old");
    const groups = [{ path: file, edits: [edit(0, 0, 3, "new")] }];
    for (const kind of ["outside", "readonly", "stale"]) {
      let message = "";
      try {
        if (kind === "outside")
          await prepareWorkspaceEdit(root, [
            { ...groups[0]!, path: path.join(root, "..", "escape.py") },
          ]);
        if (kind === "readonly") {
          await chmod(file, 0o444);
          await prepareWorkspaceEdit(root, groups);
        }
        if (kind === "stale") {
          const prepared = await prepareWorkspaceEdit(root, groups);
          await writeFile(file, "changed");
          await commitWorkspaceEdit(root, prepared, () => []);
        }
      } catch (e) {
        message = String(e);
      } finally {
        await chmod(file, 0o644);
      }
      assert.ok(message.length > 0, kind);
    }
    // Directory junctions need no Windows symlink privilege.
    const link = path.join(root, "junction");
    const outside = await mkdtemp(path.join(tmpdir(), "orca-b-link-"));
    try {
      await writeFile(path.join(outside, "b.py"), "old");
      await symlink(outside, link, "junction");
      let message = "";
      try {
        await prepareWorkspaceEdit(root, [
          { path: path.join(link, "b.py"), edits: groups[0]!.edits },
        ]);
      } catch (e) {
        message = String(e);
      }
      assert.ok(message.includes("links"));
    } finally {
      await rm(link, { recursive: true, force: true });
      await rm(outside, { recursive: true, force: true });
    }
  }));
test("rollback keeps a recovery backup instead of overwriting another writer's changes", async () =>
  fixture(async (root) => {
    const a = path.join(root, "a.py"),
      b = path.join(root, "b.py");
    await writeFile(a, "old");
    await writeFile(b, "old");
    const prepared = await prepareWorkspaceEdit(
      root,
      [a, b].map((file) => ({ path: file, edits: [edit(0, 0, 3, "new")] })),
    );
    const { rename } = await import("node:fs/promises");
    let count = 0,
      message = "";
    try {
      await commitWorkspaceEdit(
        root,
        prepared,
        () => [],
        "en",
        async (from, to) => {
          if (++count === 2) {
            await writeFile(a, "outside edit");
            throw new Error("fixture locked file");
          }
          return rename(from, to);
        },
      );
    } catch (e) {
      message = String(e);
    }
    const backup = (await readdir(root)).find((file) => file.endsWith(".bak"));
    assert.ok(backup);
    assert.ok(message.includes(backup!));
    assert.equal(await readFile(path.join(root, backup!), "utf8"), "old");
    assert.equal(await readFile(a, "utf8"), "outside edit");
  }));
test("Ruff discovery uses override then platform PATH and reports install commands", () => {
  assert.equal(
    findRuff({
      env: { RUFF_BIN: "override", PATH: "C:\\tools" },
      platform: "win32",
      isFile: (p) => p === "override",
    }),
    "override",
  );
  assert.equal(
    findRuff({
      env: { PATH: "C:\\tools" },
      platform: "win32",
      isFile: (p) => p === "C:\\tools\\ruff.exe",
    }),
    "C:\\tools\\ruff.exe",
  );
  assert.equal(
    findRuff({
      env: { PATH: "/bin" },
      platform: "linux",
      isFile: (p) => p === "/bin/ruff",
    }),
    "/bin/ruff",
  );
  assert.throws(
    () => findRuff({ env: {}, isFile: () => false }),
    /pip install ruff.*uv tool install ruff/,
  );
  assert.deepEqual(ruffArgs("C:\\demo\\a.py"), [
    "format",
    "--stdin-filename",
    "C:\\demo\\a.py",
    "-",
  ]);
});
test("Ruff subprocess transports stdin, preserves EOL/BOM, reports stderr and times out", async () =>
  fixture(async (root) => {
    const file = path.join(root, "a.py");
    const run = (script: string, timeoutMs = 2000) =>
      formatWithRuff(file, "\uFEFFx=1\r\n", "en", {
        executable: process.execPath,
        args: ["-e", script],
        timeoutMs,
      });
    assert.equal(
      await run(
        "process.stdin.resume();process.stdin.on('end',()=>process.stdout.write('x = 1\\n'))",
      ),
      "\uFEFFx = 1\r\n",
    );
    let message = "";
    try {
      await run(
        "process.stdin.resume();process.stdin.on('end',()=>{process.stderr.write('syntax fixture');process.exitCode=2})",
      );
    } catch (e) {
      message = String(e);
    }
    assert.ok(message.includes("syntax fixture"));
    try {
      await run("setInterval(()=>{},1000)", 40);
    } catch (e) {
      message = String(e);
    }
    assert.ok(message.includes("timed out"));
    assert.deepEqual(await readdir(root), []);
  }));
test("completion applies primary replacement and auto import in one undoable transaction", () => {
  assert.ok(
    execFileSync(process.execPath, ["scripts/completion-test.mjs", "imports"], {
      encoding: "utf8",
    }).includes("passed"),
  );
});
test("completion snippets insert tab stops and automatic imports atomically", () => {
  assert.ok(
    execFileSync(
      process.execPath,
      ["scripts/completion-test.mjs", "snippets"],
      { encoding: "utf8" },
    ).includes("passed"),
  );
});
test("signature help has exact UTF-16 position and trigger/retrigger request context", () => {
  assert.ok(
    execFileSync(
      process.execPath,
      ["scripts/completion-test.mjs", "signature"],
      { encoding: "utf8" },
    ).includes("passed"),
  );
});
test("Problems aggregate severity, relative paths, replacement and payload size", () => {
  const problems = new Problems(),
    root = tmpdir();
  problems.set(
    root,
    path.join(root, "a.py"),
    [{ ...edit(0, 0, 1, ""), message: "warning", severity: 2 }],
    2,
  );
  problems.set(root, path.join(root, "b.py"), [
    { ...edit(3, 0, 1, ""), message: "error", severity: 1 },
  ]);
  assert.equal(problems.summary().items[0]?.relativePath, "b.py");
  problems.set(root, path.join(root, "a.py"), [], 1);
  assert.equal(problems.summary().total, 2);
  problems.set(root, path.join(root, "a.py"), [], 3);
  assert.equal(problems.summary().total, 1);
  problems.set(
    root,
    path.join(root, "large.py"),
    Array.from({ length: 2000 }, () => ({
      range: edit(0, 0, 1, "").range,
      message: "😀".repeat(5000),
    })),
  );
  assert.ok(Buffer.byteLength(JSON.stringify(problems.summary())) < 256 * 1024);
  assert.ok(problems.summary().truncated);
});
test("Problems panel uses relative paths, live summaries and the existing navigation request", async () => {
  const calls: any[] = [];
  const problem = {
    uri: uri(path.join(tmpdir(), "models.py")),
    path: path.join(tmpdir(), "models.py"),
    relativePath: "python_demo/models.py",
    range: edit(8, 6, 15, "").range,
    message: "fixture diagnostic",
    severity: 1,
    source: "Pyright",
  };
  const host = mockHost({
    requests: {
      "python.request": (input) => {
        calls.push(input);
        return input.action === "problems"
          ? { summary: { items: [problem], total: 1, truncated: false } }
          : { opened: true };
      },
    },
  });
  const rendered = await mount(panel, { host, locale: "en" });
  await rendered.settled();
  assert.ok(
    JSON.stringify(rendered.tree()).includes("python_demo/models.py"),
    JSON.stringify({ tree: rendered.tree(), calls }),
  );
  await rendered.press({ type: "Button", text: /python_demo\/models\.py/ });
  assert.deepEqual(calls.at(-1), {
    action: "open",
    uri: problem.uri,
    position: { line: 8, character: 6 },
    locale: "en",
  });
  await rendered.post("python.problems", {
    items: [],
    total: 0,
    truncated: false,
  });
  assert.ok(rendered.find({ text: "No problems in analyzed files" }));
  assert.deepEqual(rendered.errors, []);
  assert.deepEqual(rendered.warnings, []);
  await rendered.unmount();
});
