import { test, assert } from "orca/testing";
import { cursorStatus, runtimeStatus, status, setEditorLocale } from "./ui";

test("editor status keeps cursor and Python/UTF-8 metadata, speaking up only for errors", () => {
  const previousDocument = globalThis.document;
  const previousOrca = globalThis.orca;
  const elements = Object.fromEntries(
    ["status", "status-position", "status-message", "status-environment"].map(
      (id) => [id, { textContent: "", title: "", classList: { toggle() {} } }],
    ),
  );
  globalThis.document = {
    getElementById: (id: string) => elements[id],
    documentElement: {},
    title: "",
  } as any;
  globalThis.orca = { locale: "en" } as any;
  try {
    setEditorLocale("en");
    cursorStatus(12, 4);
    runtimeStatus("Python 3.12.9");
    status("Ready");
    assert.equal(elements["status-message"].textContent, "");
    status("Broken", true);
    assert.equal(elements["status-message"].textContent, "Broken");
    assert.equal(elements.status.title, "Broken");
    assert.equal(elements["status-position"].textContent, "Ln 12, Col 4");
    assert.equal(
      elements["status-environment"].textContent,
      "Python 3.12.9 · UTF-8",
    );
    assert.equal(elements.status.textContent, "");
    setEditorLocale("zh-CN");
    cursorStatus(2, 6);
    runtimeStatus(null);
    assert.equal(elements["status-position"].textContent, "第 2 行，第 6 列");
    assert.equal(elements["status-environment"].textContent, "Python · UTF-8");
    assert.equal(
      elements["status-environment"].title,
      "未检测到 Python 解释器版本。",
    );
  } finally {
    globalThis.document = previousDocument;
    globalThis.orca = previousOrca;
  }
});
