import { test, assert, mount, mockHost } from "orca/testing";
import { h, Stack, Button, type PanelContext } from "orca";
import * as panel from "./panel";
import { defaults } from "./settings";
import { t } from "./i18n";
import { browserPlatform, parseKeybinding } from "./keybindings";

const inventory = {
  languageServer: {
    name: "basedpyright",
    installed: true,
    path: "/tools/basedpyright",
    version: "basedpyright 1.40.2",
  },
  ruff: { name: "ruff", installed: false, path: "", version: "" },
};
const service = {
  name: "basedpyright",
  executable: inventory.languageServer.path,
  ready: true,
  semanticHighlighting: true,
  inlayHints: true,
};
const items = [
  { file: "models.py", line: 0, severity: 1 },
  { file: "main.py", line: 2, severity: 1 },
  { file: "models.py", line: 4, severity: 2 },
  { file: "main.py", line: 6, severity: 3 },
].map(({ file, line, severity }) => ({
  uri: "file:///workspace/" + file,
  path: "/workspace/" + file,
  relativePath: file,
  range: { start: { line, character: 0 }, end: { line, character: 2 } },
  severity,
  source: "basedpyright",
  message: "diagnostic " + line,
}));
function fixture() {
  const calls: any[] = [];
  const host = mockHost({
    requests: {
      "python.request": (input) => {
        calls.push(input);
        if (input.action === "problems")
          return { summary: { items, total: items.length, truncated: false } };
        if (input.action === "toolsStatus")
          return { tools: inventory, languageServer: service };
        if (input.action === "chooseProgram")
          return { path: "/custom/my formatter" };
        if (input.action === "recordShortcut")
          return { recording: true, message: t("en", "recordGuide") };
        return {
          settings: input.action === "settingsSave" ? input.settings : defaults,
          languageServer: service,
        };
      },
    },
  });
  return { calls, host };
}

test("outline severity filters and dot-only diagnostics retain accessible file disclosure and exact row navigation in both languages", async () => {
  for (const locale of ["en", "zh-CN"]) {
    const { host, calls } = fixture();
    const view = await mount(panel, { host, locale });
    try {
      const nodes = (tree: any): any[] =>
        typeof tree === "object" && tree
          ? [tree, ...(tree.children || []).flatMap(nodes)]
          : [];
      const boxes = nodes(view.tree()).filter((node) => node.type === "Box");
      assert.equal(view.findAll({ type: "Badge" }).length, 0);
      const pills = boxes.filter(
        (node) =>
          node.props.radius === "full" && node.props.direction === "row",
      );
      assert.equal(pills.length, 3);
      assert.ok(
        pills.every(
          (node) =>
            node.props.radius === "full" && node.props.border === "accent",
        ),
      );
      const squares = view.findAll({ type: "Text", text: "■" });
      assert.equal(squares.length, 3);
      assert.deepEqual(
        squares.map((node: any) => node.props.tone),
        ["danger", "warning", "neutral"],
      );
      assert.ok(view.find({ type: "Code", text: "models.py" }));
      assert.ok(
        view.find({
          type: "Text",
          text: t(locale, "problemLine", { line: 5 }),
        }),
      );
      assert.ok(!view.find({ type: "Button", text: "Open file" }));
      assert.equal(
        view.findAll({ type: "Text", text: /(?:problems|条) · basedpyright/ })
          .length,
        2,
      );
      await view.press({
        label: t(locale, "expandProblemFile", { file: "main.py" }),
      });
      await view.press({ testId: "problem-file-file:///workspace/main.py" });
      assert.equal(view.find({ text: "diagnostic 2" }), null);
      await view.press({ testId: "problem-file-file:///workspace/main.py" });
      await view.press({ type: "ListItem", text: /diagnostic 2/ });
      assert.deepEqual(calls.at(-1), {
        action: "open",
        uri: items[1].uri,
        position: items[1].range.start,
        locale,
      });
      assert.deepEqual(view.errors, []);
      assert.deepEqual(view.warnings, []);
    } finally {
      await view.unmount();
    }
  }
});

test("service versions occupy their own line and the ordinary save toolbar changes its leading status from saved to dirty and back", async () => {
  const { host } = fixture();
  const view = await mount(panel, { host });
  const nodes = (tree: any): any[] =>
    typeof tree === "object" && tree
      ? [tree, ...(tree.children || []).flatMap(nodes)]
      : [];
  const toolbar = () =>
    nodes(view.tree()).find(
      (node) =>
        node.type === "Toolbar" &&
        node.props.label === t("en", "settingsActions"),
    );
  const status = () => toolbar().children[0];
  try {
    assert.ok(view.find({ type: "Text", text: "1.40.2" }));
    assert.ok(view.find({ type: "Text", text: t("en", "notDetected") }));
    assert.equal(view.findAll({ type: "Badge" }).length, 0);
    assert.equal(status().props.grow, true);
    assert.equal(status().children[0].props.tone, "success");
    assert.deepEqual(
      toolbar()
        .children.slice(1)
        .map((node: any) => node.type),
      ["Button", "Button"],
    );
    await view.type({ type: "Input", label: t("en", "idleMinutes") }, "4", {
      replace: true,
    });
    assert.equal(status().children[0].props.tone, "warning");
    await view.press({ type: "Button", text: t("en", "saveSettings") });
    assert.equal(status().children[0].props.tone, "success");
    assert.ok(view.find({ type: "Text", text: t("en", "settingsSaved") }));
    assert.deepEqual(view.errors, []);
    assert.deepEqual(view.warnings, []);
  } finally {
    await view.unmount();
  }
});

test("severity counts filter diagnostics without collapsing either the section or chosen file state", async () => {
  const { host } = fixture();
  const view = await mount(panel, { host });
  try {
    assert.ok(view.find({ type: "Link", text: "2 errors" }));
    assert.ok(view.find({ type: "Link", text: "1 warnings" }));
    assert.ok(view.find({ type: "Link", text: "1 info" }));
    await view.press({ type: "Link", text: "2 errors" });
    assert.ok(view.find({ label: "Collapse problems" }));
    assert.equal(view.find({ text: "diagnostic 0" }), null);
    assert.ok(view.find({ text: "diagnostic 4" }));
    await view.press({ type: "Link", text: "2 errors" });
    await view.press({ label: "Collapse problems" });
    await view.press({ type: "Link", text: "1 warnings" });
    assert.ok(view.find({ label: "Expand problems" }));
    assert.equal(view.find({ text: "diagnostic 0" }), null);
    await view.press({ label: "Expand problems" });
    assert.ok(view.find({ text: "diagnostic 0" }));
    assert.equal(view.find({ text: "diagnostic 4" }), null);
    await view.post("python.problems", { items, total: 99, truncated: true });
    assert.ok(view.find({ type: "Link", text: "2 errors" }));
    await view.press({ testId: "problem-file-file:///workspace/models.py" });
    await view.press({ type: "Link", text: "1 info" });
    await view.press({ type: "Link", text: "1 info" });
    assert.equal(view.find({ text: "diagnostic 0" }), null);
    assert.ok(
      view.find({ text: t("en", "receivedProblems", { count: 4, total: 99 }) }),
    );
    assert.deepEqual(view.errors, []);
    assert.deepEqual(view.warnings, []);
  } finally {
    await view.unmount();
  }
});

test("program-path expansion refreshes detection and fills the input without persisting an automatic path", async () => {
  const { host, calls } = fixture();
  const view = await mount(panel, { host });
  try {
    assert.equal(
      view.find({ type: "Input", label: t("en", "pyrightPath") }),
      null,
    );
    await view.press({ testId: "path-basedpyright" });
    assert.equal(
      view.valueOf({ type: "Input", label: t("en", "pyrightPath") }),
      "/tools/basedpyright",
    );
    assert.ok(
      calls.filter((call) => call.action === "toolsStatus").length >= 2,
    );
    assert.ok(view.find({ text: "Detected: /tools/basedpyright" }));
    await view.press({ text: "Save" });
    assert.equal(
      calls.find((call) => call.action === "settingsSave").settings.pyrightPath,
      "",
    );
    await view.type(
      { type: "Input", label: t("en", "pyrightPath") },
      "/custom/server",
      { replace: true },
    );
    await view.press({ testId: "path-basedpyright" });
    await view.press({ testId: "path-basedpyright" });
    assert.equal(
      view.valueOf({ type: "Input", label: t("en", "pyrightPath") }),
      "/custom/server",
    );
    assert.ok(view.find({ text: "Custom program path" }));
    assert.deepEqual(view.errors, []);
    assert.deepEqual(view.warnings, []);
  } finally {
    await view.unmount();
  }
});

test("missing programs show a truthful detection hint and Choose file updates the draft only", async () => {
  const { host, calls } = fixture();
  const view = await mount(panel, { host });
  try {
    await view.press({ testId: "path-ruff" });
    assert.equal(
      view.valueOf({ type: "Input", label: t("en", "ruffPath") }),
      "",
    );
    assert.ok(view.find({ text: t("en", "programNotInstalled") }));
    await view.press({ testId: "choose-ruff" });
    assert.equal(
      view.valueOf({ type: "Input", label: t("en", "ruffPath") }),
      "/custom/my formatter",
    );
    assert.equal(
      calls.filter((call) => call.action === "settingsSave").length,
      0,
    );
    assert.ok(view.find({ type: "Callout", label: "Unsaved changes" }));
    assert.deepEqual(view.errors, []);
    assert.deepEqual(view.warnings, []);
  } finally {
    await view.unmount();
  }
});

test("single-page headings, program-path disclosure and missing-program hints follow English and Chinese", async () => {
  for (const locale of ["en", "zh-CN"]) {
    const { host } = fixture();
    const view = await mount(panel, { host, locale });
    try {
      for (const key of [
        "services",
        "editorBehavior",
        "resourceLimits",
        "shortcuts",
      ] as const)
        assert.ok(view.find({ type: "Text", text: t(locale, key) }));
      assert.equal(view.findAll({ type: "Tabs" }).length, 0);
      await view.press({
        label: t(locale, "expandProgramPath", { tool: "ruff" }),
      });
      assert.ok(view.find({ text: t(locale, "programNotInstalled") }));
      assert.ok(
        view.find({
          label: t(locale, "collapseProgramPath", { tool: "ruff" }),
        }),
      );
      assert.deepEqual(view.errors, []);
      assert.deepEqual(view.warnings, []);
    } finally {
      await view.unmount();
    }
  }
});

test("reopening a panel clears pending picker, detection and saved flags before old requests finish", async () => {
  let holdDetection = false,
    holdPicker = false;
  let finishDetection!: (value: {
      tools: typeof inventory;
      languageServer: typeof service;
    }) => void,
    finishPicker!: (value: { cancelled: true }) => void;
  let detectionStarted!: () => void, pickerStarted!: () => void;
  const detecting = new Promise<void>((resolve) => {
    detectionStarted = resolve;
  });
  const picking = new Promise<void>((resolve) => {
    pickerStarted = resolve;
  });
  const host = mockHost({
    requests: {
      "python.request": (input) => {
        if (input.action === "toolsStatus") {
          if (holdDetection)
            return new Promise((resolve) => {
              finishDetection = resolve;
              detectionStarted();
            });
          return { tools: inventory, languageServer: service };
        }
        if (input.action === "chooseProgram") {
          if (holdPicker)
            return new Promise((resolve) => {
              finishPicker = resolve;
              pickerStarted();
            });
          return { path: "/custom/reopened formatter" };
        }
        return {
          settings: input.settings || defaults,
          languageServer: service,
        };
      },
    },
  });
  let context!: PanelContext;
  let controller = new AbortController();
  let subscriptions: PanelContext["subscriptions"] = [];
  let cleanup: ReturnType<typeof panel.setup>;
  const close = () => {
    controller.abort();
    cleanup?.();
    subscriptions.forEach((subscription) => subscription.dispose());
    subscriptions = [];
  };
  const start = () => {
    cleanup = panel.setup({
      ...context,
      signal: controller.signal,
      subscriptions,
    });
  };
  // A fresh mount resets every atom in the kit. Re-run setup in the same
  // runtime to exercise the retained atoms that triggered this regression.
  const view = await mount(
    {
      setup(ctx: PanelContext) {
        context = ctx;
        start();
        return close;
      },
      default() {
        return h(
          Stack,
          null,
          h(
            Button,
            {
              onPress: () => {
                close();
                controller = new AbortController();
                start();
              },
            },
            "Reopen panel",
          ),
          h(panel.default, null),
        );
      },
    },
    { host },
  );
  let detectionPress: Promise<void> | undefined,
    pickerPress: Promise<void> | undefined,
    reopenPress: Promise<void> | undefined;
  try {
    await view.press({ text: "Save" });
    assert.ok(view.find({ text: t("en", "settingsSaved") }));
    holdDetection = true;
    detectionPress = view.press({ testId: "path-ruff" });
    await detecting;
    await new Promise<void>((resolve) => setImmediate(resolve));
    holdPicker = true;
    pickerPress = view.press({ testId: "choose-ruff" });
    await picking;
    holdDetection = holdPicker = false;
    reopenPress = view.press({ text: "Reopen panel" });
    await new Promise<void>((resolve) => setImmediate(resolve));
    assert.equal(view.find({ testId: "choose-ruff" })?.disabled, false);
    assert.equal(
      view.find({ type: "Input", label: t("en", "ruffPath") })?.disabled,
      false,
    );
    assert.equal(view.find({ text: t("en", "settingsSaved") }), null);
    finishDetection({ tools: inventory, languageServer: service });
    finishPicker({ cancelled: true });
    await Promise.all([detectionPress, pickerPress, reopenPress]);
    await view.press({ testId: "choose-ruff" });
    assert.equal(
      view.valueOf({ type: "Input", label: t("en", "ruffPath") }),
      "/custom/reopened formatter",
    );
    assert.deepEqual(view.errors, []);
    assert.deepEqual(view.warnings, []);
  } finally {
    finishDetection?.({ tools: inventory, languageServer: service });
    finishPicker?.({ cancelled: true });
    await Promise.allSettled(
      [detectionPress, pickerPress, reopenPress].filter(Boolean),
    );
    await view.unmount();
  }
});

test("feature descriptions and capability reasons live in tooltips instead of permanent help text", async () => {
  const { host } = fixture();
  const view = await mount(panel, { host });
  try {
    assert.equal(view.findAll({ type: "Switch" }).length, 4);
    assert.equal(view.findAll({ type: "Tab" }).length, 0);
    assert.equal(view.findAll({ type: "Card" }).length, 0);
    assert.equal(
      view.find({ type: "Text", text: t("en", "inlayDescription") }),
      null,
    );
    assert.equal(
      view.find({ label: "About Type inference" })?.props?.tooltip,
      t("en", "inlayDescription"),
    );
    await view.post("python.languageServer", { ...service, inlayHints: false });
    assert.equal(
      view.find({ type: "Switch", label: "Type inference" })?.disabled,
      true,
    );
    assert.ok(
      String(
        view.find({ label: "About Type inference" })?.props?.tooltip,
      ).includes(t("en", "noInlay")),
    );
    assert.deepEqual(view.errors, []);
    assert.deepEqual(view.warnings, []);
  } finally {
    await view.unmount();
  }
});

test("clickable keycaps dispatch recording, apply saved keys immediately and restore the six defaults", async () => {
  const { host, calls } = fixture();
  const view = await mount(panel, { host });
  try {
    await view.post("python.editorActionsState", {
      active: true,
      unavailable: {},
    });
    await view.press({ testId: "record-definition" });
    assert.equal(calls.at(-1).action, "recordShortcut");
    assert.equal(calls.at(-1).target, "definition");
    await view.post("python.keyRecording", {
      target: "definition",
      state: "saved",
      binding: "Mod+K",
    });
    assert.ok(
      view.find({
        testId: "record-definition",
        text: parseKeybinding("Mod+K", browserPlatform())!.label,
      }),
    );
    await view.press({ testId: "reset-shortcuts" });
    assert.ok(view.find({ testId: "record-definition", text: "F12" }));
    assert.ok(view.find({ type: "Callout", label: "Unsaved changes" }));
    assert.deepEqual(view.errors, []);
    assert.deepEqual(view.warnings, []);
  } finally {
    await view.unmount();
  }
});
