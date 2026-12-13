import { test, assert, mountWorker, mockHost, mount } from "orca/testing";
import { execFileSync } from "node:child_process";

import {
  defaultKeybindings,
  parseKeybinding,
  keybindingErrors,
  normalizeKeybindings,
  keybindingFromEvent,
  possibleGlobalConflict,
  shortcutActions,
} from "./keybindings";
import { defaults, normalizeSettings } from "./settings";

import * as worker from "./worker";
import * as panel from "./panel";
import { t } from "./i18n";

test("shortcut parser canonicalizes Mod and Ctrl and maps to native CodeMirror keys on Windows and macOS", () => {
  assert.deepEqual(parseKeybinding(" shift + mod + k ", "win32"), {
    value: "Mod+Shift+K",
    identity: "Ctrl+Shift+K",
    label: "Ctrl+Shift+K",
    codeMirror: "Ctrl-Shift-k",
  });
  assert.deepEqual(parseKeybinding("Mod+Shift+K", "darwin"), {
    value: "Mod+Shift+K",
    identity: "Meta+Shift+K",
    label: "Cmd+Shift+K",
    codeMirror: "Cmd-Shift-k",
  });
  assert.equal(
    parseKeybinding("Control+Alt+f", "darwin")?.codeMirror,
    "Ctrl-Alt-f",
  );
  assert.equal(parseKeybinding("Mod+K", "linux")?.identity, "Ctrl+K");
  assert.equal(parseKeybinding("cmd+shift+o", "darwin")?.value, "Meta+Shift+O");
  assert.equal(parseKeybinding("Ctrl+Minus")?.codeMirror, "Ctrl--");
  assert.equal(parseKeybinding("Alt+Plus")?.codeMirror, "Alt-+");
});

test("shortcut parser rejects empty, modifier-only, legacy, multi-key and malformed strings", () => {
  for (const input of [
    "",
    " ",
    "Mod",
    "Shift",
    "Ctrl+Shift",
    "Ctrl-K",
    "Ctrl++K",
    "Ctrl+A+B",
    "Unknown+K",
    "F25",
    "Ctrl+Ctrl+K",
    "Mod+Ctrl+K",
    "Dead",
    null,
    12,
  ])
    assert.equal(parseKeybinding(input, "win32"), null, String(input));
});

test("duplicate shortcut validation accounts for physical Mod aliases and names the conflicting action", () => {
  const errors = keybindingErrors(
    { ...defaultKeybindings, definition: "Ctrl+Shift+O" },
    "win32",
  );
  assert.deepEqual(errors.definition, {
    kind: "duplicate",
    conflict: "outline",
  });
  assert.deepEqual(errors.outline, {
    kind: "duplicate",
    conflict: "definition",
  });
  assert.deepEqual(
    keybindingErrors(
      { ...defaultKeybindings, definition: "Ctrl+Shift+O" },
      "darwin",
    ),
    {},
  );
  assert.equal(
    keybindingErrors({ ...defaultKeybindings, rename: "" }).rename?.kind,
    "invalid",
  );
});

test("invalid or legacy loaded bindings fall back visibly, including conflicts introduced by fallback", () => {
  const recovered = normalizeKeybindings({
    ...defaultKeybindings,
    definition: "Ctrl-K",
    references: "F12",
    rename: "Shift",
  });
  assert.deepEqual(recovered.keybindings, defaultKeybindings);
  assert.ok(recovered.recovered.includes("definition"));
  assert.ok(recovered.recovered.includes("references"));
  assert.ok(recovered.recovered.includes("rename"));
  assert.equal(normalizeKeybindings(undefined).recovered.length, 6);
  assert.deepEqual(
    normalizeSettings({ keybindings: { ...defaultKeybindings, format: "" } })
      .keybindings,
    defaultKeybindings,
  );
});

test("recording maps primary modifiers portably, rejects bare modifiers and warns without refusing global chords", () => {
  const event = {
    key: "K",
    ctrlKey: true,
    metaKey: false,
    altKey: false,
    shiftKey: true,
  };
  assert.equal(keybindingFromEvent(event, "win32")?.value, "Mod+Shift+K");
  assert.equal(
    keybindingFromEvent({ ...event, ctrlKey: false, metaKey: true }, "darwin")
      ?.value,
    "Mod+Shift+K",
  );
  assert.equal(
    keybindingFromEvent({ ...event, key: "Control", shiftKey: false }),
    null,
  );
  assert.equal(possibleGlobalConflict("Mod+W"), true);
  assert.equal(possibleGlobalConflict("Mod+Shift+P", "darwin"), true);
  assert.equal(possibleGlobalConflict("F12"), false);
  assert.ok(parseKeybinding("Mod+W"));
});

test("all six default shortcuts execute the intended action and live reconfiguration preserves document and selection", () => {
  const output = execFileSync(
    process.execPath,
    ["scripts/shortcut-keymap-test.mjs"],
    { encoding: "utf8" },
  );
  assert.ok(output.includes("PASS: default and custom keymaps"));
});

test("custom bindings persist under settings, broadcast to open editors and reject conflicting saves atomically", async () => {
  const host = mockHost(),
    mounted = await mountWorker(worker, { host });
  try {
    const keybindings = { ...defaultKeybindings, definition: "Mod+Shift+K" };
    const reply = await mounted.request("python.request", {
      action: "settingsSave",
      settings: { ...defaults, keybindings },
    });
    assert.deepEqual(reply.settings.keybindings, keybindings);
    assert.deepEqual(
      (host.data().storage.settings as any).keybindings,
      keybindings,
    );
    assert.ok(
      mounted.posts.some(
        (post) =>
          post.event === "python.settings" &&
          (post.payload as any).settings.keybindings.definition ===
            "Mod+Shift+K",
      ),
    );
    const invalid = await mounted.request("python.request", {
      action: "settingsSave",
      settings: {
        ...defaults,
        keybindings: { ...keybindings, definition: "F2" },
      },
    });
    assert.equal(invalid.errors.keybindings.definition.conflict, "rename");
    assert.deepEqual(
      (host.data().storage.settings as any).keybindings,
      keybindings,
    );
  } finally {
    await mounted.deactivate();
  }
});

test("loading old settings exposes recovered key warnings and panel renders their localized explanation", async () => {
  const mounted = await mountWorker(worker, {
    host: mockHost({
      storage: {
        settings: {
          ...defaults,
          keybindings: { ...defaultKeybindings, rename: "Ctrl-K" },
        },
      },
    }),
  });
  try {
    const result = await mounted.request("python.request", {
      action: "settingsGet",
    });
    assert.deepEqual(result.keybindingWarnings, ["rename"]);
    assert.equal(result.settings.keybindings.rename, "F2");
    const view = await mount(panel, {
      locale: "zh-CN",
      host: mockHost({ requests: { "python.request": () => result } }),
    });
    assert.ok(view.find({ type: "Callout", label: /已恢复默认/ }));
    view.unmount();
    const count = mounted.posts.length;
    await mounted.request("python.request", {
      action: "settingsSave",
      settings: result.settings,
    });
    const broadcast = mounted.posts
      .slice(count)
      .find((post) => post.event === "python.settings");
    assert.ok(broadcast);
    assert.deepEqual((broadcast!.payload as any).keybindingWarnings, []);
  } finally {
    await mounted.deactivate();
  }
});

test("settings fields validate live, block duplicate saves and permit warned global chords", async () => {
  const view = await mount(panel, {
    host: mockHost({
      requests: { "python.request": () => ({ settings: defaults }) },
    }),
  });
  try {
    await view.press({ label: "Edit Go to definition shortcut" });
    const input = { type: "Input", label: "Go to definition shortcut" };
    await view.type(input, "F2", { replace: true });
    assert.ok(view.find({ text: "Conflicts with Rename." }));
    assert.equal(view.find({ type: "Button", text: "Save" })?.disabled, true);
    await view.type(input, "Mod", { replace: true });
    assert.ok(view.find({ text: t("en", "keyInvalid") }));
    await view.type(input, "Mod+W", { replace: true });
    assert.equal(view.find({ type: "Button", text: "Save" })?.disabled, false);
    assert.ok(view.find({ text: t("en", "keyGlobalWarning") }));
    assert.deepEqual(view.errors, []);
    assert.deepEqual(view.warnings, []);
  } finally {
    view.unmount();
  }
});

test("editor recording is targeted, rejects spoofed or conflicting input, persists success and cancels without saving", async () => {
  let dispatch: any,
    stored: any = null;
  const posts: any[] = [];
  worker.default({
    commands: { register() {} },
    storage: {
      get: async () => stored,
      set: async (_: string, value: any) => {
        stored = structuredClone(value);
      },
      onDidChange() {},
    },
    panels: {
      handle: (_: string, fn: any) => {
        dispatch = fn;
      },
      post: (event: string, payload: any, options: any) => {
        posts.push({ event, payload, ...options });
        if (event === "python.command" && payload.action === "recordKey")
          queueMicrotask(() => {
            void request(options.panel, "editor", {
              action: "shortcutRecorderReady",
              token: payload.token,
            });
          });
      },
    },
    events: { on() {} },
    host: { call: async () => ({}) },
    log() {},
  } as any);
  const request = (id: string, surface: string, input: any) =>
    dispatch(
      { locale: "en", ...input },
      {
        panel: { id, surface, contributionId: "python" },
        signal: new AbortController().signal,
      },
    );
  try {
    assert.equal(
      (
        await request("sidebar", "panel", {
          action: "recordShortcut",
          target: "definition",
        })
      ).message,
      t("en", "recordNeedsEditor"),
    );
    await request("editor", "editor", { action: "editorFocus" });
    const start = async () => {
      await request("sidebar", "panel", {
        action: "recordShortcut",
        target: "definition",
      });
      return posts
        .filter(
          (post) =>
            post.event === "python.command" &&
            post.payload.action === "recordKey",
        )
        .at(-1);
    };
    let command = await start();
    assert.equal(command.panel, "editor");
    assert.equal(
      (
        await request("other", "editor", {
          action: "recordedShortcut",
          token: command.payload.token,
          binding: "Mod+Shift+K",
        })
      ).ok,
      false,
    );
    const conflict = await request("editor", "editor", {
      action: "recordedShortcut",
      token: command.payload.token,
      binding: "F2",
    });
    assert.equal(conflict.error, "Conflicts with Rename.");
    assert.equal(stored, null);
    command = await start();
    assert.equal(
      (
        await request("editor", "editor", {
          action: "recordedShortcut",
          token: command.payload.token,
          binding: "Mod+Shift+K",
        })
      ).ok,
      true,
    );
    assert.equal((stored as any).keybindings.definition, "Mod+Shift+K");
    assert.ok(
      posts.some(
        (post) =>
          post.event === "python.settings" &&
          post.payload.settings.keybindings.definition === "Mod+Shift+K",
      ),
    );
    command = await start();
    await request("editor", "editor", {
      action: "cancelShortcutRecording",
      token: command.payload.token,
    });
    assert.equal((stored as any).keybindings.definition, "Mod+Shift+K");
    assert.equal(posts.at(-1).payload.state, "cancelled");
    for (const post of posts)
      assert.deepEqual(JSON.parse(JSON.stringify(post.payload)), post.payload);
  } finally {
    worker.deactivate();
  }
});

test("shortcut UI translations include recording, validation, recovery and global warnings in English and Chinese", () => {
  for (const key of [
    "shortcutBinding",
    "recordShortcut",
    "resetShortcut",
    "record",
    "restoreDefault",
    "recordNeedsEditor",
    "recordGuide",
    "recordOverlay",
    "recordSaved",
    "recordUnavailable",
    "recordCancelled",
    "keyInvalid",
    "keyDuplicate",
    "keyRecovered",
    "keyGlobalWarning",
    "keyFormatHelp",
  ] as const) {
    assert.ok(!/[\u3400-\u9fff]/.test(t("en", key)));
    assert.ok(/[\u3400-\u9fff]/.test(t("zh-CN", key)));
  }
});
