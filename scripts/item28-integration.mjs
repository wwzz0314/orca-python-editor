import { build } from "esbuild";
import { mkdtemp, writeFile, readFile, mkdir, rm } from "node:fs/promises";
import { existsSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import assert from "node:assert/strict";
await mkdir(".orca/item28", { recursive: true });
for (const name of ["worker", "lsp"])
  await build({
    entryPoints: [`src/${name}.ts`],
    outfile: `.orca/item28/${name}.mjs`,
    bundle: true,
    platform: "node",
    format: "esm",
  });
const worker = await import(
  pathToFileURL(path.resolve(".orca/item28/worker.mjs"))
);
const { LspClient, findPyright } = await import(
  pathToFileURL(path.resolve(".orca/item28/lsp.mjs"))
);
const root = await mkdtemp(path.join(tmpdir(), "orca-python-item28-"));
const report = { temporary: root, checks: [], realServers: {} };
let dispatch;
let stored = null;
const posts = [];
let diagnosticListener;
const workspaces = [];
const drafts = new Map();
const req = (input, id = "main", signal = new AbortController().signal) =>
  dispatch(
    { locale: "en", ...input },
    { panel: { id, surface: "editor", contributionId: "python" }, signal },
  );
const source =
  'from pathlib import Path\n\ndef greet(name: str):\n    return "Hello " + name\n\nmessage = greet("Orca")\nroot = Path(".")\n';
const servers = [];
try {
  for (let i = 0; i < 3; i++) {
    const directory = path.join(root, "root-" + i);
    await mkdir(directory);
    const file = path.join(directory, "demo.py");
    await writeFile(file, source);
    await writeFile(
      path.join(directory, "models.py"),
      'class Character:\n    def __init__(self, name: str = "Orca"):\n        self.name = name\n',
    );
    await writeFile(
      path.join(directory, "pyrightconfig.json"),
      JSON.stringify({
        typeCheckingMode: "basic",
        autoImportCompletions: true,
      }),
    );
    workspaces.push({ id: "root" + i, path: directory });
    drafts.set("frame" + i, { file, text: source });
  }
  worker.default({
    storage: {
      async get() {
        return stored;
      },
      async set(_key, value) {
        stored = structuredClone(value);
      },
      onDidChange() {
        return { dispose() {} };
      },
    },
    host: {
      async call(method) {
        if (method === "workspace.list") return { workspaces };
        if (method === "workspace.readContext")
          return { workspaceId: workspaces[0].id };
        return {};
      },
    },
    panels: {
      handle(_name, fn) {
        dispatch = fn;
      },
      post(event, payload) {
        posts.push({ event, payload });
        diagnosticListener?.(event, payload);
        if (event === "python.draftCheck")
          queueMicrotask(async () => {
            for (const [id, draft] of drafts)
              if (
                payload.paths.some(
                  (p) => p.toLowerCase() === draft.file.toLowerCase(),
                )
              )
                await req(
                  {
                    action: "draftSnapshot",
                    token: payload.token,
                    text: draft.text,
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
  for (const [id, d] of drafts)
    await req({ action: "bind", path: d.file, text: d.text }, id);
  assert.equal((await req({ action: "status" })).roots.length, 0);
  report.checks.push("lazy-bind: zero servers");
  const file = drafts.get("frame0").file;
  const range = {
    start: { line: 0, character: 0 },
    end: { line: source.split("\n").length - 1, character: 0 },
  };
  const semantic = await req(
    { action: "decorations", kind: "semantic", text: source, range },
    "frame0",
  );
  assert.ok(semantic.result?.data.length > 0, JSON.stringify(semantic));
  report.semantic = {
    tokens: semantic.result.data.length / 5,
    legend: semantic.legend,
  };
  const inlay = await req(
    { action: "decorations", kind: "inlay", text: source, range },
    "frame0",
  );
  assert.ok(inlay.result?.length > 0, JSON.stringify(inlay));
  report.inlay = inlay.result;
  report.realServers.basedpyright = (
    await req({ action: "settingsGet" })
  ).languageServer;
  const initial = (await req({ action: "settingsGet" })).settings;
  const bad = await req({
    action: "settingsSave",
    settings: {
      ...initial,
      pyrightPath: path.join(root, "missing.exe"),
      maxRoots: 9,
    },
  });
  assert.ok(bad.errors.pyrightPath && bad.errors.maxRoots);
  report.checks.push("settings: invalid path/range rejected inline");
  await req({
    action: "settingsSave",
    settings: {
      ...initial,
      inlayHints: false,
      semanticHighlighting: false,
      completion: false,
      diagnostics: false,
      maxRoots: 1,
      idleMinutes: 1,
    },
  });
  assert.equal(
    (
      await req(
        { action: "decorations", kind: "inlay", text: source, range },
        "frame0",
      )
    ).disabled,
    true,
  );
  assert.equal(
    (
      await req(
        { action: "decorations", kind: "semantic", text: source, range },
        "frame0",
      )
    ).disabled,
    true,
  );
  assert.deepEqual(
    (await req({ action: "feature", method: "completion" }, "frame0")).result,
    [],
  );
  assert.equal((await req({ action: "diagnostics" }, "frame0")).disabled, true);
  assert.ok(
    posts.some(
      (p) => p.event === "python.settings" && !p.payload.settings.inlayHints,
    ),
  );
  report.checks.push(
    "live settings: feature gates + broadcast without rebinding",
  );
  for (const id of drafts.keys()) {
    await req(
      {
        action: "feature",
        method: "hover",
        params: { position: { line: 2, character: 5 } },
      },
      id,
    );
    assert.equal((await req({ action: "status" })).roots.length, 1);
  }
  report.checks.push(
    "maxRoots=1: three bound roots never create more than one server",
  );
  await req({ action: "settingsReset" });
  const huge = "#x\n".repeat(5001);
  const limited = await req(
    { action: "decorations", kind: "inlay", text: huge, range },
    "frame0",
  );
  assert.equal(limited.limited, true);
  await req({ action: "sync", text: source }, "frame0");
  report.checks.push("large document: no new hint request");
  const missing = path.join(workspaces[0].path, "missing_import.py");
  const missingText = "hero = Character()\n";
  await writeFile(missing, missingText);
  drafts.set("missing", { file: missing, text: missingText });
  const models = path.join(workspaces[0].path, "models.py");
  const modelsText = await readFile(models, "utf8");
  await req({ action: "bind", path: models, text: modelsText }, "models");
  await req(
    {
      action: "feature",
      method: "hover",
      text: modelsText,
      params: { position: { line: 0, character: 8 } },
    },
    "models",
  );
  await req({ action: "bind", path: missing, text: missingText }, "missing");
  await req({ action: "diagnostics", text: missingText }, "missing");
  // An analysis request waits behind pending background work before code actions use diagnostics.
  await req(
    {
      action: "feature",
      method: "hover",
      text: missingText,
      params: { position: { line: 0, character: 8 } },
    },
    "missing",
  );
  let actions = await req(
    {
      action: "codeActions",
      text: missingText,
      range: {
        start: { line: 0, character: 8 },
        end: { line: 0, character: 16 },
      },
    },
    "missing",
  );
  report.workerStatus = await req({ action: "status" });
  report.missingImportActions = actions;
  report.missingDiagnostics = posts.filter(
    (p) => p.event === "python.diagnostics" && p.payload.path === missing,
  );
  await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("Missing-file diagnostics did not arrive")), 8000);
    diagnosticListener = (event, payload) => {
      if (event === "python.diagnostics" && payload.path.toLowerCase() === missing.toLowerCase()) {
        clearTimeout(timer); diagnosticListener = undefined; resolve();
      }
    };
    const cached = posts.find(p => p.event === "python.diagnostics" && p.payload.path.toLowerCase() === missing.toLowerCase());
    if (cached) diagnosticListener(cached.event, cached.payload);
  });
  actions = await req(
    {
      action: "codeActions",
      text: missingText,
      range: {
        start: { line: 0, character: 8 },
        end: { line: 0, character: 16 },
      },
    },
    "missing",
  );
  report.retriedActions = actions;
  assert.ok(actions.items?.some(a => a.title === "from models import Character"), JSON.stringify(actions));
  if (actions.items?.length) {
    const selected =
      actions.items.find((a) => /import/i.test(a.title)) || actions.items[0];
    try {
      const preview = await req(
        {
          action: "codeActionPreview",
          token: actions.token,
          index: selected.index,
          text: missingText,
        },
        "missing",
      );
      report.actionPreview = preview;
      await req(
        { action: "codeActionApply", token: preview.token, text: missingText },
        "missing",
      );
      const after = await readFile(missing, "utf8");
      report.importAfter = after;
      report.checks.push(
        "real code action applied through shared atomic WorkspaceEdit transaction",
      );
    } catch (error) {
      report.actionLimitation = String(error);
    }
  }
  assert.ok(report.importAfter?.includes("from models import Character"), report.actionLimitation || "Import action was not applied");
  const pyright = findPyright({
    isFile: (p) =>
      /(?:^|[\\/])pyright-langserver(?:\.|$)/i.test(p) && existsSync(p),
  });
  const fallback = new LspClient(workspaces[0].path, () => {}, pyright);
  servers.push(fallback);
  await fallback.ready;
  report.realServers.pyright = fallback.capabilities;
  assert.equal(fallback.capabilities.semanticTokensProvider, undefined);
  assert.equal(fallback.capabilities.inlayHintProvider, undefined);
  await req({
    action: "settingsSave",
    settings: { ...initial, pyrightPath: pyright },
  });
  const unsupported = await req(
    { action: "decorations", kind: "inlay", text: source, range },
    "frame0",
  );
  assert.ok(unsupported.unsupported);
  assert.equal(
    (await req({ action: "settingsGet" })).languageServer.inlayHints,
    false,
  );
  report.checks.push(
    "real Pyright fallback: unsupported capabilities reported without unsupported LSP requests",
  );
  report.success = true;
} catch (error) {
  report.success = false;
  report.error = String(error.stack || error);
  process.exitCode = 1;
} finally {
  worker.deactivate();
  for (const server of servers) server.dispose();
  await rm(root, { recursive: true, force: true });
  await writeFile(
    "reports/item28-integration.json",
    JSON.stringify(report, null, 2),
  );
  console.log(JSON.stringify(report, null, 2));
}
