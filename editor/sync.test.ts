import { assert, mockEditorHost, test } from "orca/testing";
import { start } from "./sync";
test("Orca document session sends typing and flushes edits", async () => {
  const host = mockEditorHost({ text: "class Character:\n    pass\n" });
  const doc = await start();
  doc.change("class Character:\n    hp = 100\n");
  await doc.flush();
  assert.equal(host.text, "class Character:\n    hp = 100\n");
  host.replace("class Character:\n    hp = 200\n");
  await host.flush();
  assert.equal(doc.value, "class Character:\n    hp = 200\n");
  doc.dispose();
  host.dispose();
});
