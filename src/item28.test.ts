import { test, assert, mockHost, mount } from "orca/testing";
import { normalizeSettings, defaults, settingsErrors } from "./settings";
import { RootPool } from "./pool";
import { filterCodeActions, actionCommand } from "./codeActions";
import {
  decodeSemanticTokens,
  mapInlayHints,
  diagnosticsInRange,
} from "../editor/lsp-model";
import * as panel from "./panel";
import { findPyright } from "./launch";
const p = (line: number, character: number) => ({ line, character });
test("semantic tokens decode relative lines, same-line starts, UTF-16 and modifier bits", () => {
  assert.deepEqual(
    decodeSemanticTokens(
      "abc x\n😀z",
      [0, 0, 3, 0, 3, 0, 4, 1, 1, 0, 1, 2, 1, 0, 0],
      {
        tokenTypes: ["parameter", "class"],
        tokenModifiers: ["readonly", "declaration"],
      },
    ),
    [
      {
        from: 0,
        to: 3,
        type: "parameter",
        modifiers: ["readonly", "declaration"],
      },
      { from: 4, to: 5, type: "class", modifiers: [] },
      { from: 8, to: 9, type: "parameter", modifiers: [] },
    ],
  );
});
test("semantic decoder rejects incomplete, negative, unsafe classes and malformed bounds", () => {
  const legend = { tokenTypes: ["class", "x onclick=bad"], tokenModifiers: [] };
  assert.deepEqual(decodeSemanticTokens("abc", [0, 0, 1], legend), []);
  assert.deepEqual(decodeSemanticTokens("abc", [-1, 0, 1, 0, 0], legend), []);
  assert.deepEqual(
    decodeSemanticTokens("abc", [0, 0, 8, 0, 0, 0, 0, 1, 1, 0], legend),
    [],
  );
  assert.deepEqual(decodeSemanticTokens("😀", [0, 1, 1, 0, 0], legend), []);
});
test("semantic range-only providers use document-relative deltas", () => {
  assert.equal(
    decodeSemanticTokens("a\nb", [1, 0, 1, 0, 0], {
      tokenTypes: ["variable"],
      tokenModifiers: [],
    })[0]?.from,
    2,
  );
});
test("inlay hint mapper supports string and label parts and normalizes type/parameter labels", () => {
  assert.deepEqual(
    mapInlayHints("var = f(1)", [
      {
        position: p(0, 3),
        kind: 1,
        label: [{ value: ": " }, { value: "int" }],
        paddingLeft: true,
      },
      { position: p(0, 8), kind: 2, label: "count:" },
    ]),
    [
      {
        pos: 3,
        text: ": int",
        kind: 1,
        paddingLeft: true,
        paddingRight: false,
      },
      {
        pos: 8,
        text: "count=",
        kind: 2,
        paddingLeft: false,
        paddingRight: false,
      },
    ],
  );
});
test("inlay mapping rejects invalid positions/kinds and limits output allocations", () => {
  assert.deepEqual(
    mapInlayHints("😀", [
      { kind: 1, label: "int", position: p(0, 1) },
      { kind: 1, label: "int", position: p(2, 0) },
      { kind: 7, label: "x", position: p(0, 0) },
    ]),
    [],
  );
  assert.equal(
    mapInlayHints(
      "x",
      Array.from({ length: 3000 }, () => ({
        kind: 1,
        position: p(0, 1),
        label: "int",
      })),
    ).length,
    2000,
  );
});
test("settings normalize missing fields, trim paths, clamp persisted numeric ranges and preserve false", () => {
  assert.deepEqual(normalizeSettings(null), defaults);
  assert.deepEqual(
    normalizeSettings({
      semanticHighlighting: false,
      maxRoots: 10,
      idleMinutes: -2,
      pyrightPath: "  /bin/server  ",
    }),
    {
      ...defaults,
      semanticHighlighting: false,
      maxRoots: 3,
      idleMinutes: 1,
      pyrightPath: "/bin/server",
    },
  );
  assert.equal(
    normalizeSettings({ completion: "false", maxRoots: NaN }).completion,
    true,
  );
  assert.equal(normalizeSettings({ idleMinutes: 1.5 }).idleMinutes, 3);
});
test("settings validation rejects out of range, decimals, empty and nonnumeric values", () => {
  assert.deepEqual(settingsErrors({ maxRoots: "3", idleMinutes: "60" }), {});
  assert.deepEqual(
    Object.keys(settingsErrors({ maxRoots: 4, idleMinutes: "" })).sort(),
    ["idleMinutes", "maxRoots"],
  );
  assert.equal(
    settingsErrors({ maxRoots: 1.5, idleMinutes: "abc" }).maxRoots,
    "settingsNumber",
  );
});
test("root pool applies live capacity reduction and idle rescheduling without starting processes", () => {
  let now = 0,
    disposed = 0;
  const pool = new RootPool(3, 180_000, () => now);
  const create = () => ({
    stopped: false,
    dispose() {
      disposed++;
      this.stopped = true;
    },
  });
  pool.acquire("a", create);
  pool.acquire("b", create);
  pool.acquire("c", create);
  pool.configure(1, 60_000);
  assert.deepEqual(pool.roots(), ["c"]);
  assert.equal(disposed, 2);
  now = 60_001;
  pool.sweep();
  assert.equal(pool.roots().length, 0);
  pool.clear();
});
test("code action filtering keeps edits, resolvable actions and commands; rejects disabled and malformed", () => {
  const items = filterCodeActions([
    null,
    { title: " " },
    { title: "disabled", edit: {}, disabled: { reason: "No" } },
    { title: "edit", kind: "quickfix", edit: {} },
    { title: "resolve", data: 1 },
    { title: "command", command: "allowed" },
    { title: "nested", command: { command: "allowed" } },
  ]);
  assert.deepEqual(
    items.map((a) => a.title),
    ["edit", "resolve", "command", "nested"],
  );
  assert.equal(actionCommand(items[2])?.command, "allowed");
  assert.equal(
    filterCodeActions(
      Array.from({ length: 200 }, () => ({ title: "Fix", edit: {} })),
    ).length,
    100,
  );
});
test("code action context includes diagnostics overlapping cursor or selection", () => {
  const diagnostics = [
    { range: { start: p(0, 0), end: p(0, 3) } },
    { range: { start: p(2, 0), end: p(2, 3) } },
  ];
  assert.deepEqual(
    diagnosticsInRange(diagnostics, { start: p(0, 2), end: p(0, 2) }),
    [diagnostics[0]],
  );
});
test("components settings save supported switches and disable unsupported Pyright features", async () => {
  const host = mockHost({
    requests: {
      "python.request": (input) =>
        input.action === "settingsGet"
          ? { settings: defaults }
          : input.action === "problems"
            ? { summary: { items: [], total: 0, truncated: false } }
            : { settings: { ...defaults, completion: false } },
    },
  });
  const mounted = await mount(panel, { host });
  await mounted.settled();
  assert.equal(mounted.find({ label: "Type inference" })?.disabled, true);
  assert.equal(
    mounted.find({ label: "Semantic highlighting" })?.disabled,
    true,
  );
  await mounted.toggle({ label: "Completion" });
  await mounted.press({ text: "Save" });
  const save = host.calls.find(
    (c) =>
      c.method === "plugin.request" &&
      (c.params as any).input?.action === "settingsSave",
  );
  assert.equal((save?.params as any).input.settings.completion, false);
  assert.ok(
    mounted.findAll({
      text: "Settings saved and applied to connected editors.",
    }).length,
  );
  await mounted.unmount();
});
test("basedpyright discovery prefers its environment override then PATH before the Pyright fallback", () => {
  const env = {
    BASEDPYRIGHT_LANGSERVER: "C:\\override\\based.exe",
    PYRIGHT_LANGSERVER: "C:\\override\\pyright.cmd",
    PATH: "C:\\bin",
  };
  const files = new Set([
    env.BASEDPYRIGHT_LANGSERVER,
    env.PYRIGHT_LANGSERVER,
    "C:\\bin\\basedpyright-langserver.exe",
    "C:\\bin\\pyright-langserver.cmd",
  ]);
  const find = () =>
    findPyright({ env, platform: "win32", isFile: (p) => files.has(p) });
  assert.equal(find(), env.BASEDPYRIGHT_LANGSERVER);
  files.delete(env.BASEDPYRIGHT_LANGSERVER);
  assert.equal(find(), "C:\\bin\\basedpyright-langserver.exe");
  files.delete("C:\\bin\\basedpyright-langserver.exe");
  assert.equal(find(), env.PYRIGHT_LANGSERVER);
  files.delete(env.PYRIGHT_LANGSERVER);
  assert.equal(find(), "C:\\bin\\pyright-langserver.cmd");
});
test("basedpyright legend selfParameter/clsParameter/builtin modifiers are negotiated without fixed indices", () => {
  assert.deepEqual(
    decodeSemanticTokens("self cls", [0, 0, 4, 1, 1, 0, 5, 3, 0, 0], {
      tokenTypes: ["clsParameter", "selfParameter"],
      tokenModifiers: ["builtin"],
    }),
    [
      { from: 0, to: 4, type: "selfParameter", modifiers: ["builtin"] },
      { from: 5, to: 8, type: "clsParameter", modifiers: [] },
    ],
  );
  assert.equal(
    mapInlayHints("def f():", [
      { kind: 1, position: p(0, 7), label: " -> int" },
    ])[0]?.text,
    "-> int",
  );
});
test("basedpyright capability event enables the two switches without remounting the settings panel", async () => {
  const host = mockHost({
    requests: {
      "python.request": (input) =>
        input.action === "problems"
          ? { summary: { items: [], total: 0, truncated: false } }
          : { settings: defaults },
    },
  });
  const mounted = await mount(panel, { host });
  await mounted.settled();
  assert.equal(mounted.find({ label: "Type inference" })?.disabled, true);
  await mounted.post("python.languageServer", {
    name: "basedpyright",
    executable: "/tools/basedpyright-langserver",
    ready: true,
    semanticHighlighting: true,
    inlayHints: true,
  });
  assert.equal(mounted.find({ label: "Type inference" })?.disabled, false);
  assert.equal(
    mounted.find({ label: "Semantic highlighting" })?.disabled,
    false,
  );
  await mounted.unmount();
});
