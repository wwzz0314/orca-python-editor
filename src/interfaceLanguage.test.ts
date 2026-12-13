import { test, assert, mount, mountWorker, mockHost } from "orca/testing";
import { defaults, normalizeSettings, settingsErrors } from "./settings";
import { resolveUiLocale, t } from "./i18n";
import * as panel from "./panel";
import * as worker from "./worker";

test("interface language defaults follow Orca, explicit choices override it and invalid settings are rejected", () => {
  assert.equal(normalizeSettings({}).uiLanguage, "auto");
  assert.equal(normalizeSettings({ uiLanguage: "fr" }).uiLanguage, "auto");
  assert.equal(resolveUiLocale("auto", "zh-CN"), "zh-CN");
  assert.equal(resolveUiLocale("auto"), "en");
  assert.equal(resolveUiLocale("en", "zh-CN"), "en");
  assert.equal(resolveUiLocale("zh-CN", "en"), "zh-CN");
  assert.equal(
    settingsErrors({ ...defaults, uiLanguage: "fr" }).uiLanguage,
    "settingsLanguage",
  );
  assert.equal(t("zh-CN", "inlayHints"), "类型推断");
  assert.equal(t("en", "inlayHints"), "Type inference");
});

test("saved interface language persists, broadcasts to editors and controls worker responses", async () => {
  const host = mockHost(),
    mounted = await mountWorker(worker, { host });
  try {
    await mounted.request("python.request", {
      action: "settingsSave",
      locale: "en",
      settings: { ...defaults, uiLanguage: "zh-CN" },
    });
    assert.equal((host.data().storage.settings as any).uiLanguage, "zh-CN");
    assert.ok(
      mounted.posts.some(
        (post) =>
          post.event === "python.settings" &&
          (post.payload as any).settings.uiLanguage === "zh-CN",
      ),
    );
    assert.equal(
      await mounted.command("python.format"),
      "先打开一个 Python 文件。",
    );
    assert.equal(
      (await mounted.request("python.request", { action: "settingsGet" }))
        .settings.uiLanguage,
      "zh-CN",
    );
  } finally {
    await mounted.deactivate();
  }
});

test("single-page language selector previews English immediately, saves the choice and leaves resources and shortcuts visible", async () => {
  const calls: any[] = [];
  const view = await mount(panel, {
    locale: "zh-CN",
    host: mockHost({
      requests: {
        "python.request": (input) => {
          calls.push(input);
          if (input.action === "problems")
            return { summary: { items: [], total: 0, truncated: false } };
          return {
            settings:
              input.action === "settingsSave" ? input.settings : defaults,
          };
        },
      },
    }),
  });
  try {
    assert.ok(view.find({ type: "Select", label: "界面语言" }));
    assert.ok(view.find({ type: "Switch", label: "类型推断" }));
    await view.select({ type: "Select", label: "界面语言" }, "en");
    for (const label of [
      "Interface language",
      "Services",
      "Editor behavior",
      "Type inference",
      "Resource limits",
      "Shortcuts",
      "Save",
    ])
      assert.ok(view.find({ label }) || view.find({ text: label }), label);
    assert.equal(view.findAll({ type: "Tab" }).length, 0);
    assert.equal(view.findAll({ type: "Card" }).length, 0);
    assert.equal(view.find({ type: "Switch", label: "Inlay hints" }), null);
    const tree = JSON.stringify(view.tree());
    const positions = [
      "Problems",
      "Interface language",
      "Services",
      "Editor behavior",
      "Resource limits",
      "Shortcuts",
      "Settings actions",
    ].map((label) => tree.indexOf('"' + label + '"'));
    assert.ok(
      positions.every(
        (position, i) => position >= 0 && (!i || position > positions[i - 1]),
      ),
      JSON.stringify(positions),
    );
    assert.ok(view.find({ testId: "record-definition" }));
    assert.ok(
      view.find({ type: "Select", label: "Maximum roots (1–3)" }),
    );
    await view.press({ label: "Edit Go to definition shortcut" });
    assert.ok(view.find({ type: "Input", label: "Go to definition shortcut" }));
    await view.press({ text: "Save" });
    const saved = calls.find((input) => input.action === "settingsSave");
    assert.equal(saved.settings.uiLanguage, "en");
    assert.equal(saved.locale, "en");
    assert.deepEqual(view.errors, []);
    assert.deepEqual(view.warnings, []);
  } finally {
    await view.unmount();
  }
});
