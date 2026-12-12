// Writes only disposable copies. The acceptance source is hashed before and after.
import { build } from "esbuild";
import {
  mkdtemp,
  cp,
  readFile,
  readdir,
  writeFile,
  mkdir,
  rm,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { createHash } from "node:crypto";
import path from "node:path";
import { pathToFileURL } from "node:url";
import assert from "node:assert/strict";
const source = process.argv[2] || "E:/KoB/Characters/python-demo";
await mkdir(".orca/b-tests", { recursive: true });
await mkdir("reports", { recursive: true });
await build({
  entryPoints: ["src/worker.ts"],
  outfile: ".orca/b-tests/worker.mjs",
  bundle: true,
  platform: "node",
  format: "esm",
});
const worker = await import(
  pathToFileURL(path.resolve(".orca/b-tests/worker.mjs"))
);
async function hashes(root, prefix = "") {
  const result = {};
  for (const entry of await readdir(path.join(root, prefix), {
    withFileTypes: true,
  })) {
    const name = path.join(prefix, entry.name);
    if (entry.isDirectory()) Object.assign(result, await hashes(root, name));
    else if (entry.isFile())
      result[name] = createHash("sha256")
        .update(await readFile(path.join(root, name)))
        .digest("hex");
  }
  return result;
}
const before = await hashes(source);
const temporary = await mkdtemp(path.join(tmpdir(), "orca-python-b-demo-"));
const root = path.join(temporary, "python-demo");
await cp(source, root, { recursive: true });
const navigation = path.join(root, "python_demo/navigation.py"),
  service = path.join(root, "python_demo/service.py");
const drafts = new Map();
const posts = [],
  calls = [],
  output = { checks: [], source, temporaryCopy: root };
let dispatch;
const request = (input, id = "main") =>
  dispatch(
    { locale: "en", ...input },
    {
      panel: { id, surface: "editor", contributionId: "python" },
      signal: new AbortController().signal,
    },
  );
const host = {
  async call(name, input) {
    calls.push({ name, input });
    if (name === "workspace.list")
      return { workspaces: [{ id: "fixture", path: root }], truncated: false };
    if (name === "workspace.readContext") return { workspaceId: "fixture" };
    return {};
  },
};
worker.default({
  host,
  panels: {
    handle(name, handler) {
      dispatch = handler;
    },
    post(event, payload) {
      posts.push({ event, payload });
      if (event === "python.draftCheck")
        queueMicrotask(async () => {
          for (const [id, file] of [
            ["main", navigation],
            ["service", service],
          ])
            if (
              payload.paths.some((p) => p.toLowerCase() === file.toLowerCase())
            )
              await request(
                {
                  action: "draftSnapshot",
                  token: payload.token,
                  text: drafts.get(id) ?? (await readFile(file, "utf8")),
                  readOnly: false,
                },
                id,
              );
        });
    },
  },
  events: { on() {} },
  log() {},
});
const position = (text, needle) => {
  const index = text.indexOf(needle);
  assert.ok(index >= 0, needle);
  const pre = text.slice(0, index);
  return {
    line: pre.split("\n").length - 1,
    character: index - pre.lastIndexOf("\n") - 1,
  };
};
try {
  await request({
    action: "bind",
    path: navigation,
    text: await readFile(navigation, "utf8"),
  });
  await request(
    { action: "bind", path: service, text: await readFile(service, "utf8") },
    "service",
  );
  assert.equal((await request({ action: "status" })).roots.length, 0);
  output.checks.push({ feature: "lazy-bind", roots: 0 });
  for (const [symbol, needle, newName] of [
    ["Character", "Character:", "RenamedCharacter"],
    ["spawn", "spawn(hero_name)", "spawn_renamed"],
    ["heal", "heal(hero, 25)", "heal_renamed"],
  ]) {
    const text = await readFile(navigation, "utf8");
    const preview = await request({
      action: "renamePreview",
      position: position(text, needle),
      newName,
      text,
    });
    assert.ok(preview.files.length >= 2, JSON.stringify(preview));
    if (symbol === "Character") {
      const diskBefore = await hashes(root);
      drafts.set(
        "service",
        (await readFile(service, "utf8")) + "\n# unsaved draft\n",
      );
      await assert.rejects(
        request({ action: "renameApply", token: preview.token, text }),
        /unsaved/,
      );
      assert.deepEqual(await hashes(root), diskBefore);
      output.checks.push({
        feature: "live-draft-refusal",
        diskUnchanged: true,
      });
      drafts.clear();
    }
    await request({ action: "renameApply", token: preview.token, text });
    const after = await readFile(navigation, "utf8");
    assert.ok(after.includes(newName));
    for (const file of preview.files)
      assert.ok((await readFile(file.path, "utf8")).includes(newName));
    const definition = await request({
      action: "feature",
      method: "definition",
      text: after,
      params: {
        position: position(
          after,
          newName +
            (symbol === "Character"
              ? ":"
              : symbol === "spawn"
                ? "(hero_name)"
                : "(hero, 25)"),
        ),
      },
    });
    assert.ok(
      definition.result?.length,
      JSON.stringify({ symbol, after, definition }),
    );
    output.checks.push({
      feature: "rename-disk-and-definition",
      symbol,
      files: preview.files,
      target: definition.result,
    });
  }
  const text = await readFile(navigation, "utf8");
  let formatMessage = "";
  try {
    const formatted = await request({ action: "format", text });
    assert.equal(typeof formatted.text, "string");
    output.checks.push({ feature: "ruff", result: "formatted" });
  } catch (error) {
    formatMessage = String(error);
    assert.match(formatMessage, /pip install ruff.*uv tool install ruff/);
    output.checks.push({
      feature: "ruff",
      result: "missing-optional-dependency",
      message: formatMessage,
    });
  }
  await request({
    action: "diagnostics",
    text: text + '\ninvalid_probe: int = "wrong"\n',
  });
  const start = Date.now();
  let summary;
  while (Date.now() - start < 15_000) {
    summary = (await request({ action: "problems" })).summary;
    if (summary.items.some((d) => d.message.includes("int"))) break;
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  const problem = summary.items.find((d) => d.message.includes("int"));
  assert.ok(problem, JSON.stringify(summary));
  await request({
    action: "open",
    uri: problem.uri,
    position: problem.range.start,
  });
  assert.ok(
    calls.some(
      (c) =>
        c.name === "editor.open" &&
        c.input.path === "python_demo/navigation.py",
    ),
  );
  assert.ok((await request({ action: "reveal" })).reveal);
  const reveal = (await request({ action: "reveal" })).reveal;
  await request({ action: "revealAck", token: reveal.token });
  assert.equal((await request({ action: "reveal" })).reveal, null);
  await new Promise((resolve) => setTimeout(resolve, 800));
  assert.ok(posts.some((p) => p.event === "python.problems"));
  assert.ok(
    posts.every(
      (p) => Buffer.byteLength(JSON.stringify(p.payload)) < 256 * 1024,
    ),
  );
  output.checks.push({
    feature: "problems-open-pendingReveal-ack",
    problem,
    summaryPosts: posts.filter((p) => p.event === "python.problems").length,
  });
  const signatureText = text + "\nspawn_renamed(\n";
  const signature = await request({
    action: "feature",
    method: "signatureHelp",
    text: signatureText,
    params: {
      position: {
        line: signatureText.split("\n").length - 2,
        character: "spawn_renamed(".length,
      },
      context: { triggerKind: 2, triggerCharacter: "(", isRetrigger: false },
    },
  });
  assert.ok(signature.result?.signatures?.length);
  output.checks.push({ feature: "signatureHelp", result: signature.result });
  output.memory = await request({ action: "status" });
  output.success = true;
} catch (error) {
  output.success = false;
  output.error = String(error);
  output.stack = error.stack;
  process.exitCode = 1;
} finally {
  worker.deactivate();
  const after = await hashes(source);
  output.fixtureUnchanged = JSON.stringify(before) === JSON.stringify(after);
  if (!output.fixtureUnchanged) process.exitCode = 1;
  await writeFile(
    "reports/b-fixture-before.json",
    JSON.stringify(before, null, 2),
  );
  await writeFile(
    "reports/b-fixture-after.json",
    JSON.stringify(after, null, 2),
  );
  await writeFile(
    "reports/b-integration.json",
    JSON.stringify(output, null, 2),
  );
  console.log(JSON.stringify(output, null, 2));
  await rm(temporary, {
    recursive: true,
    force: true,
    maxRetries: 3,
    retryDelay: 100,
  });
}
