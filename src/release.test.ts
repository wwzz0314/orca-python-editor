import { assert, mockHost, mountWorker, test, mount } from "orca/testing";
import { findPyright, spawnCommand } from "./launch";
import { PendingReveals, locate } from "./navigation";
import { uri, fromUri } from "./paths";
import { t, isChinese } from "./i18n";
import { RootPool, largeDocument } from "./pool";
import * as main from "./worker";
import * as panel from "./panel";

test("Windows cmd launch quotes the whole path and sends no shell arguments (DEP0190)", () => {
  assert.deepEqual(
    spawnCommand("C:\\Program Files\\Pyright\\pyright-langserver.cmd", "win32"),
    {
      command: '"C:\\Program Files\\Pyright\\pyright-langserver.cmd" --stdio',
      args: [],
      shell: true,
    },
  );
  assert.deepEqual(
    spawnCommand("C:\\Apps & Tools\\pyright-langserver.CMD", "win32").args,
    [],
  );
  assert.throws(() =>
    spawnCommand("C:\\bad%PATH%\\pyright-langserver.cmd", "win32"),
  );
});
test("native Windows, Linux and macOS executables never invoke a shell", () => {
  for (const [executable, platform] of [
    ["C:\\Program Files\\pyright-langserver.exe", "win32"],
    ["/tools with spaces/pyright-langserver", "linux"],
    ["/opt/bin/pyright-langserver", "darwin"],
  ]) {
    assert.deepEqual(spawnCommand(executable!, platform as NodeJS.Platform), {
      command: executable,
      args: ["--stdio"],
      shell: false,
    });
  }
});
test("discovery honors override then Windows cmd/exe PATH entries, never machine defaults", () => {
  const env = {
    PYRIGHT_LANGSERVER: "C:\\Override\\pyright.cmd",
    PATH: '"C:\\Program Files\\Tools";C:\\bin',
  };
  const files = new Set([
    env.PYRIGHT_LANGSERVER,
    "C:\\Program Files\\Tools\\pyright-langserver.exe",
    "C:\\bin\\pyright-langserver.cmd",
  ]);
  assert.equal(
    findPyright({ platform: "win32", env, isFile: (p) => files.has(p) }),
    env.PYRIGHT_LANGSERVER,
  );
  files.delete(env.PYRIGHT_LANGSERVER);
  assert.equal(
    findPyright({ platform: "win32", env, isFile: (p) => files.has(p) }),
    "C:\\Program Files\\Tools\\pyright-langserver.exe",
  );
});
test("POSIX discovery and missing-server error work independently of this machine", () => {
  assert.equal(
    findPyright({
      platform: "linux",
      env: { PATH: "/opt/bin:/usr/local/bin" },
      isFile: (p) => p === "/usr/local/bin/pyright-langserver",
    }),
    "/usr/local/bin/pyright-langserver",
  );
  assert.throws(
    () => findPyright({ platform: "darwin", env: {}, isFile: () => false }),
    /Install Pyright locally/,
  );
  assert.throws(
    () =>
      findPyright({
        platform: "linux",
        env: {},
        isFile: () => false,
        locale: "zh-CN",
      }),
    /不会自动下载/,
  );
});
test("Windows, UNC and POSIX file URI round trips preserve Unicode, spaces and reserved characters", () => {
  for (const [file, platform] of [
    ["C:\\项目 space\\100%#name.py", "win32"],
    ["\\\\server\\share\\人物 1.py", "win32"],
    ["/home/user/人物 100%#?.py", "linux"],
    ["/Users/dev/a b.py", "darwin"],
  ])
    assert.equal(fromUri(uri(file!, platform!), platform!), file);
  assert.throws(() => fromUri("https://example.com/a.py"), /Only local/);
});
test("pending reveals survive cold opening, isolate files and require the newest token", () => {
  const pending = new PendingReveals();
  const first = pending.set("a.py", { line: 8, character: 6 });
  const latest = pending.set("a.py", { line: 17, character: 4 });
  pending.set("b.py", { line: 0, character: 0 });
  pending.ack("a.py", first.token);
  assert.equal(pending.get("a.py")?.token, latest.token);
  pending.ack("b.py", latest.token);
  assert.ok(pending.get("b.py"));
  pending.ack("a.py", latest.token);
  assert.equal(pending.get("a.py"), null);
  pending.clear();
  assert.equal(pending.snapshot().length, 0);
});
test("location states distinguish no-file, ambiguity and a unique candidate", () => {
  assert.deepEqual(locate([]), { state: "no-file", candidates: [] });
  assert.deepEqual(locate(["a.py", "b.py"]), {
    state: "ambiguous",
    candidates: ["a.py", "b.py"],
  });
  assert.deepEqual(locate(["a.py", "a.py"]), {
    state: "resolved",
    path: "a.py",
  });
});
test("unsaved documents give a localized save/path action without starting Pyright", async () => {
  const host = mockHost({
    results: {
      "workspace.list": { workspaces: [], truncated: false },
      "workspace.readContext": null,
    },
  });
  const worker = await mountWorker(main, { host });
  const result = await worker.request("python.request", {
    action: "bind",
    text: "",
    locale: "en-US",
  });
  assert.equal(result.state, "no-file");
  assert.ok(result.error.includes("Save this file first"));
  const zh = await worker.request("python.request", {
    action: "bind",
    text: "",
    locale: "zh-CN",
  });
  assert.ok(zh.error.includes("先保存"));
  const relative = await worker.request("python.request", {
    action: "bind",
    path: "relative.py",
    text: "",
  });
  assert.ok(relative.error.includes("absolute path"));
  await worker.deactivate();
});
test("typography is read through the worker and live events forward the exact value", async () => {
  const value = {
    fontFamily: "Test Mono",
    cssFontFamily: '"Test Mono", monospace',
    fontSize: 17,
    lineHeight: 26,
    fontWeight: "400",
    fontLigatures: false,
    wordWrap: "on" as const,
    minimap: false,
  };
  const worker = await mountWorker(main, {
    host: mockHost({ results: { "editor.readTypography": value } }),
  });
  assert.deepEqual(
    (await worker.request("python.request", { action: "typography" }))
      .typography,
    value,
  );
  await worker.emit("editor.typography.changed", value);
  assert.equal(worker.posts[0]?.event, "python.typography");
  assert.deepEqual(worker.posts[0]?.payload, value);
  await worker.deactivate();
});
test("English is default and Chinese variants never mix the other UI language", async () => {
  for (const locale of ["en", "en-US", "fr-FR", undefined])
    assert.equal(t(locale, "outline"), "Outline");
  for (const locale of ["zh", "zh-CN", "zh-TW"]) {
    assert.ok(isChinese(locale));
    assert.equal(t(locale, "outline"), "大纲");
  }
  assert.equal(t("en", "cursor", { line: 9, column: 7 }), "Ln 9, Col 7");
  const en = await mount(panel, { locale: "en-US" });
  assert.ok(JSON.stringify(en.tree()).includes("Open a .py"));
  en.unmount();
  const zh = await mount(panel, { locale: "zh-CN" });
  assert.ok(zh.summary().join(" ").includes("Python 编辑器"));
  zh.unmount();
});
test("resource pool reuses roots, disposes the least recently used and expires idle roots", () => {
  let now = 0,
    made = 0;
  const pool = new RootPool(2, 180_000, () => now);
  const make = () => ({
    stopped: false,
    id: ++made,
    dispose() {
      this.stopped = true;
    },
  });
  const a = pool.acquire("a", make).value;
  now++;
  const b = pool.acquire("b", make).value;
  now++;
  assert.equal(pool.acquire("a", make).value, a);
  now++;
  pool.acquire("c", make);
  assert.equal(pool.roots().length, 2);
  assert.equal(b.stopped, true);
  assert.equal(a.stopped, false);
  now += 180_001;
  pool.sweep();
  assert.deepEqual(pool.roots(), []);
  assert.equal(a.stopped, true);
  pool.clear();
});
test("large-file limits use UTF-8 bytes and line count without allocating line arrays", () => {
  assert.equal(largeDocument("x".repeat(1_000_001)), true);
  assert.equal(largeDocument("人".repeat(340_000)), true);
  assert.equal(largeDocument("x\n".repeat(5000)), true);
  assert.equal(largeDocument("x\n".repeat(4999)), false);
});
