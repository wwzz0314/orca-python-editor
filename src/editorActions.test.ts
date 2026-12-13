import { test, assert, mountWorker, mount, mockHost } from "orca/testing";
import { readFile } from "node:fs/promises";
import {
  editorActionItems,
  actionUnavailable,
  menuPosition,
  type ActionState,
} from "./editorActions";
import { t } from "./i18n";
import * as worker from "./worker";
import * as panel from "./panel";

const ready: ActionState = {
  connected: true,
  readOnly: false,
  large: false,
  languageService: true,
  formatter: true,
};

test("context menu catalogue retains all six exact keyboard mappings and their existing CodeMirror handlers", async () => {
  assert.deepEqual(
    editorActionItems
      .slice(0, 6)
      .map(({ id, shortcut, key }) => [id, shortcut, key]),
    [
      ["definition", "F12", "F12"],
      ["references", "Shift+F12", "Shift-F12"],
      ["outline", "Ctrl+Shift+O", "Mod-Shift-o"],
      ["rename", "F2", "F2"],
      ["format", "Ctrl+Alt+F", "Mod-Alt-f"],
      ["codeActions", "Alt+Enter", "Alt-Enter"],
    ],
  );
  const main = await readFile(
    new URL("../editor/main.ts", import.meta.url),
    "utf8",
  );
  assert.ok(main.includes("actionKeys.reconfigure"));
  assert.ok(/shortcutKeymap\s*\(\s*settings\.keybindings/.test(main));
  const html = await readFile(
    new URL("../editor/index.html", import.meta.url),
    "utf8",
  );
  assert.ok(!html.includes('id="toolbar"'));
  assert.ok(html.includes('<footer id="status"'));
  assert.ok(html.includes('id="results"'));
});

test("disabled actions explain disconnected, read-only, large-file and missing service states", () => {
  for (const { id } of editorActionItems) {
    assert.equal(actionUnavailable(id, ready), undefined);
    assert.equal(
      actionUnavailable(id, { ...ready, connected: false }),
      "notConnected",
    );
  }
  for (const id of ["rename", "format", "codeActions"] as const)
    assert.equal(
      actionUnavailable(id, { ...ready, readOnly: true }),
      "readOnly",
    );
  for (const id of [
    "definition",
    "references",
    "outline",
    "diagnostics",
  ] as const)
    assert.equal(
      actionUnavailable(id, { ...ready, readOnly: true }),
      undefined,
    );
  assert.equal(
    actionUnavailable("definition", { ...ready, large: true }),
    undefined,
  );
  assert.equal(
    actionUnavailable("diagnostics", { ...ready, large: true }),
    undefined,
  );
  for (const id of [
    "references",
    "outline",
    "rename",
    "format",
    "codeActions",
  ] as const)
    assert.equal(actionUnavailable(id, { ...ready, large: true }), "largeFile");
  for (const id of [
    "definition",
    "references",
    "outline",
    "rename",
    "codeActions",
  ] as const)
    assert.equal(
      actionUnavailable(id, { ...ready, languageService: false }),
      "noLanguageService",
    );
  assert.equal(
    actionUnavailable("format", { ...ready, languageService: false }),
    undefined,
  );
  assert.equal(
    actionUnavailable("format", { ...ready, formatter: false }),
    "noRuff",
  );
});

test("context menu flips at viewport edges and clamps tiny viewports", () => {
  assert.deepEqual(menuPosition(50, 60, 340, 250, 1000, 800), {
    left: 50,
    top: 60,
  });
  assert.deepEqual(menuPosition(990, 790, 340, 250, 1000, 800), {
    left: 650,
    top: 540,
  });
  assert.deepEqual(menuPosition(2, 2, 92, 72, 100, 80), { left: 4, top: 4 });
});

test("all palette commands return a clear message when no Python editor exists", async () => {
  const mounted = await mountWorker(worker);
  try {
    for (const { id } of editorActionItems)
      assert.equal(
        await mounted.command("python." + id),
        t("en", "openPythonFirst"),
      );
    assert.ok(!mounted.posts.some((post) => post.event === "python.command"));
    const reply = await mounted.request("python.request", {
      action: "editorCommand",
      command: "format",
      locale: "zh-CN",
    });
    assert.equal(reply.message, "先打开一个 Python 文件。");
  } finally {
    await mounted.deactivate();
  }
});

test("worker routes only to latest focused editor, ignores panels and background requests, and removes closed frames", async () => {
  let dispatch: any;
  const commands = new Map<string, () => unknown>();
  const posts: any[] = [];
  worker.default({
    commands: {
      register: (id: string, fn: () => unknown) => commands.set(id, fn),
    },
    storage: { get: async () => null, onDidChange() {} },
    panels: {
      handle: (_: string, fn: any) => {
        dispatch = fn;
      },
      post: (event: string, payload: unknown, options: any) =>
        posts.push({ event, payload, ...options }),
    },
    events: { on() {} },
    host: { call: async () => ({}) },
    log() {},
  } as any);
  const request = (
    id: string,
    action: string,
    surface = "editor",
    state = ready,
  ) =>
    dispatch(
      { action, editorState: state, locale: "en" },
      {
        panel: { id, surface, contributionId: "python" },
        signal: new AbortController().signal,
      },
    );
  try {
    await request("first", "editorFocus");
    await request("second", "editorFocus");
    await request("first", "problems");
    await request("sidebar", "editorActionsState", "panel");
    commands.get("python.diagnostics")!();
    assert.equal(posts.at(-1).panel, "second");
    assert.deepEqual(posts.at(-1).payload, { action: "diagnostics" });
    await request("second", "close");
    commands.get("python.diagnostics")!();
    assert.equal(posts.at(-1).panel, "first");
    await request("first", "editorFocus", "editor", {
      ...ready,
      connected: false,
    });
    assert.equal(commands.get("python.rename")!(), t("en", "notConnected"));
    await request("first", "close");
    assert.equal(
      commands.get("python.diagnostics")!(),
      t("en", "openPythonFirst"),
    );
  } finally {
    worker.deactivate();
  }
});

test("sidebar is a single page with six visible keycaps and no editor action toolbar", async () => {
  for (const locale of ["en", "zh-CN"]) {
    const view = await mount(panel, {
      locale,
      host: mockHost({ requests: { "python.request": () => ({}) } }),
    });
    try {
      assert.equal(view.findAll({ type: "Tab" }).length, 0);
      assert.equal(view.findAll({ type: "Card" }).length, 0);
      assert.equal(view.findAll({ type: "Switch" }).length, 4);
      assert.ok(
        !view.find({ type: "Toolbar", label: t(locale, "editorActions") }),
      );
      assert.ok(view.find({ text: t(locale, "recordNeedsEditor") }));
      const ids = editorActionItems
        .filter((item) => item.id !== "diagnostics")
        .map((item) => item.id);
      for (const id of ids)
        assert.equal(view.find({ testId: "record-" + id })?.disabled, true);
      await view.post("python.editorActionsState", {
        active: true,
        unavailable: {},
      });
      for (const id of ids)
        assert.equal(view.find({ testId: "record-" + id })?.disabled, false);
      await view.press({
        label: t(locale, "editShortcut", { action: t(locale, "definition") }),
      });
      assert.ok(
        view.find({
          type: "Input",
          label: t(locale, "shortcutBinding", {
            action: t(locale, "definition"),
          }),
        }),
      );
      assert.deepEqual(view.errors, []);
      assert.deepEqual(view.warnings, []);
    } finally {
      await view.unmount();
    }
  }
});

test("manifest palette titles and new action UI use the same English and Chinese translations", async () => {
  const manifest = JSON.parse(
    await readFile(new URL("../orca-plugin.json", import.meta.url), "utf8"),
  );
  for (const { id } of editorActionItems) {
    const command = manifest.contributes.commands.find(
      (command: any) => command.id === "python." + id,
    );
    assert.equal(command.when, "workspace");
    assert.equal(command.title, t("en", id) + " / " + t("zh-CN", id));
  }
  assert.ok(!manifest.contributes.statusBarItems);
  for (const key of [
    "editorActions",
    "openPythonFirst",
    "noLanguageService",
    "connectFile",
    "commandSent",
  ] as const) {
    assert.ok(!/[\u3400-\u9fff]/.test(t("en", key)));
    assert.ok(/[\u3400-\u9fff]/.test(t("zh-CN", key)));
  }
});
