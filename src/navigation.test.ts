import { assert, mockHost, mountWorker, test } from "orca/testing";
import * as main from "./worker";
import { contains, fromUri, uri, workspaceFor } from "./paths";
import path from "node:path";
const root = path.resolve("navigation-test");
const demo = path.resolve("navigation-demo");

test("URI round trip preserves spaces, Chinese and percent signs", () => {
  const file = path.join(root, "导航 项目", "100%", "人物.py");
  assert.equal(fromUri(uri(file)), file);
  assert.equal(contains(root, path.join(root + "-other", "a.py")), false);
  assert.equal(contains(root, path.join(root, "a.py")), true);
  if (process.platform === "win32") assert.equal(contains(root, path.join(root.toUpperCase(), "a.py")), true);
});
test("workspace selection prefers the longest local root and excludes remote hosts", () => {
  const rows = [
    { path: root, hostId: "local" },
    { path: path.join(root, "pkg"), hostId: "ssh:server" },
    { path: path.join(root, "pkg"), hostId: null },
  ];
  assert.equal(workspaceFor(rows, path.join(root, "pkg", "a.py")), rows[2]);
  assert.equal(workspaceFor(rows, path.join(root + "-elsewhere", "a.py")), undefined);
});
test("cross-file open is never filtered to the current URI and posts a reveal only after opening", async () => {
  const host = mockHost({
    results: {
      "workspace.list": {
        workspaces: [
          {
            id: "demo",
            kind: "folder",
            name: "Demo",
            path: demo,
            branch: null,
            hostId: "local",
          },
        ],
        truncated: false,
      },
      "workspace.open": { opened: true },
      "editor.open": { opened: true },
    },
  });
  const worker = await mountWorker(main, { host });
  const result = await worker.request("python.request", {
    action: "open",
    uri: uri(path.join(demo, "models.py")),
    position: { line: 17, character: 6 },
  });
  assert.equal(result.opened, true);
  assert.equal(worker.posts.length, 1);
  const post = worker.posts[0];
  assert.equal(post.event, "python.reveal");
  assert.deepEqual((post.payload as any).position, { line: 17, character: 6 });
  await worker.deactivate();
});
test("an unowned target fails explicitly before a reveal is sent", async () => {
  const host = mockHost({
    results: { "workspace.list": { workspaces: [], truncated: false } },
  });
  const worker = await mountWorker(main, { host });
  let error = "";
  try {
    await worker.request("python.request", {
      action: "open",
      uri: uri(path.resolve("outside", "a.py")),
      position: { line: 1, character: 0 },
    });
  } catch (e) {
    error = String(e);
  }
  assert.ok(error.includes("local Orca workspace"));
  assert.equal(worker.posts.length, 0);
  await worker.deactivate();
});
