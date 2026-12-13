import { test, assert, mockHost, mount } from "orca/testing";
import { mkdtemp, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import {
  ToolManager,
  runTool,
  toolCommand,
  type Installation,
  type RunOptions,
} from "./tools";
import * as panel from "./panel";
import { defaults } from "./settings";

async function fixture(names: string[]) {
  const directory = await mkdtemp(path.join(tmpdir(), "python-editor-tools-"));
  for (const name of names)
    await writeFile(
      path.join(directory, name + (process.platform === "win32" ? ".exe" : "")),
      "fixture",
    );
  return {
    directory,
    env: { PATH: directory, UV_TOOL_BIN_DIR: directory },
    cleanup: () => rm(directory, { recursive: true, force: true }),
  };
}
const ok = { code: 0, stdout: "", stderr: "" };

test("Python metadata comes from a bounded interpreter version probe and stays unknown on failure", async () => {
  const f = await fixture(["python3"]);
  const signal = new AbortController().signal;
  let response = { code: 0, stdout: "Python 3.12.9\n", stderr: "" };
  const manager = new ToolManager(() => {}, async (command, options) => {
    assert.deepEqual(command.args, ["--version"]);
    assert.equal(options?.signal, signal);
    assert.equal(options?.timeoutMs, 3000);
    return response;
  }, f.env);
  try {
    assert.equal(await manager.pythonVersion(undefined, signal), "Python 3.12.9");
    response = { code: 1, stdout: "", stderr: "not found" };
    assert.equal(await manager.pythonVersion(undefined, signal), null);
    response = { code: 0, stdout: "other program 1.2.3", stderr: "" };
    assert.equal(await manager.pythonVersion(undefined, signal), null);
  } finally { manager.dispose(); await f.cleanup(); }
});

test("installer commands quote Windows wrappers and refuse shell metacharacters", () => {
  assert.deepEqual(
    toolCommand(
      {
        executable: "C:\\Apps & Tools\\npm.cmd",
        args: ["install", "--global", "basedpyright"],
      },
      "win32",
    ),
    {
      command: '"C:\\Apps & Tools\\npm.cmd" install --global basedpyright',
      args: [],
      shell: true,
    },
  );
  assert.throws(() =>
    toolCommand(
      { executable: "C:\\%PATH%\\npm.cmd", args: ["install"] },
      "win32",
    ),
  );
  assert.throws(() =>
    toolCommand({ executable: "npm.cmd", args: ["ruff & whoami"] }, "win32"),
  );
  assert.equal(
    toolCommand(
      { executable: "/bin/uv", args: ["tool", "install", "ruff"] },
      "linux",
    ).shell,
    false,
  );
});

test("install preview never installs, requires its owner token, allows one job and cancels", async () => {
  const f = await fixture(["uv"]);
  const calls: string[][] = [];
  let finish!: (value: {
    code: number;
    stdout: string;
    stderr: string;
    stopped: "cancelled";
  }) => void;
  let complete!: () => void;
  const completed = new Promise<void>((resolve) => {
    complete = resolve;
  });
  let activeSignal: AbortSignal | undefined;
  const manager = new ToolManager(
    (state) => {
      if (state.state !== "running") complete();
    },
    async (command, options) => {
      calls.push(command.args);
      activeSignal = options?.signal;
      return new Promise((resolve) => {
        finish = resolve;
        options?.signal?.addEventListener(
          "abort",
          () => resolve({ ...ok, code: -1, stopped: "cancelled" }),
          { once: true },
        );
      });
    },
    f.env,
  );
  try {
    const plan = await manager.prepare("basedpyright", false, "owner");
    assert.deepEqual(calls, []);
    assert.ok(plan.command.includes("tool install basedpyright"));
    assert.throws(() => manager.start(plan.token, plan.tool, "other"));
    assert.throws(() => manager.start(plan.token, "ruff", "owner"));
    assert.throws(() => manager.start("unconfirmed", plan.tool, "owner"));
    const job = manager.start(plan.token, plan.tool, "owner");
    assert.equal(job.state, "running");
    assert.throws(() => manager.start(plan.token, plan.tool, "owner"));
    await assert.rejects(
      manager.prepare("ruff", false, "owner"),
      /installation is running/,
    );
    manager.cancel("wrong id");
    assert.equal(activeSignal?.aborted, false);
    manager.cancel(job.id);
    await completed;
    assert.equal(activeSignal?.aborted, true);
    assert.equal(manager.state?.state, "cancelled");
    assert.deepEqual(calls, [["tool", "install", "basedpyright"]]);
    assert.throws(() => manager.start(plan.token, plan.tool, "owner"));
  } finally {
    manager.dispose();
    await f.cleanup();
  }
});

test("installation planning uses pip without uv and npm only for basedpyright", async () => {
  const f = await fixture(["python", "npm"]);
  const pip = new ToolManager(
    () => {},
    async () => ok,
    f.env,
  );
  const npm = new ToolManager(
    () => {},
    async () => ({ ...ok, code: 1 }),
    f.env,
  );
  try {
    assert.ok(
      (await pip.prepare("ruff", true, "owner")).command.includes(
        "-m pip install --user --upgrade ruff",
      ),
    );
    assert.ok(
      (await npm.prepare("basedpyright", false, "owner")).command.includes(
        "install --global basedpyright",
      ),
    );
    await assert.rejects(
      npm.prepare("ruff", false, "owner"),
      /No supported installer/,
    );
    await assert.rejects(
      pip.prepare("ruff; whoami", false, "owner"),
      /Choose basedpyright or ruff/,
    );
  } finally {
    pip.dispose();
    npm.dispose();
    await f.cleanup();
  }
});

test("successful uv installation detects its configured executable directory", async () => {
  const f = await fixture(["uv"]);
  const bin = await mkdtemp(path.join(tmpdir(), "python-editor-bin-"));
  const ruff = path.join(
    bin,
    process.platform === "win32" ? "ruff.exe" : "ruff",
  );
  await writeFile(ruff, "fixture");
  let complete!: () => void;
  const completed = new Promise<void>((resolve) => {
    complete = resolve;
  });
  const manager = new ToolManager(
    (state) => {
      if (state.state !== "running") complete();
    },
    async (command) => {
      if (command.args.includes("--bin")) return { ...ok, stdout: bin + "\n" };
      if (command.args.includes("--version"))
        return { ...ok, stdout: "ruff 1.2.3\n" };
      return { ...ok, stdout: "Installed ruff" };
    },
    f.env,
  );
  try {
    const plan = await manager.prepare("ruff", false, "owner");
    manager.start(plan.token, plan.tool, "owner");
    await completed;
    assert.equal(manager.state?.state, "succeeded");
    assert.equal(manager.findFormatter(), ruff);
    const status = await manager.status(defaults);
    assert.equal(status.ruff.path, ruff);
    assert.equal(status.ruff.version, "ruff 1.2.3");
  } finally {
    manager.dispose();
    await f.cleanup();
    await rm(bin, { recursive: true, force: true });
  }
});

test("tool subprocess output is bounded and deadlines and cancellation stop it", async () => {
  const output = await runTool({
    executable: process.execPath,
    args: [
      "-e",
      "process.stdout.write('x'.repeat(15000));process.stderr.write('y'.repeat(15000))",
    ],
  });
  assert.equal(output.code, 0);
  assert.equal(output.stdout.length, 12000);
  assert.equal(output.stderr.length, 12000);
  const timed = await runTool(
    { executable: process.execPath, args: ["-e", "setTimeout(()=>{},30000)"] },
    { timeoutMs: 100 },
  );
  assert.equal(timed.stopped, "timedOut");
  const controller = new AbortController();
  const cancelled = runTool(
    {
      executable: process.execPath,
      args: ["-e", "process.stdout.write('ready');setTimeout(()=>{},30000)"],
    },
    {
      signal: controller.signal,
      onOutput: () => controller.abort(),
    },
  );
  assert.equal((await cancelled).stopped, "cancelled");
});

const inventory = {
  languageServer: {
    name: "basedpyright",
    path: "/tools/basedpyright-langserver",
    version: "basedpyright 1.0",
    installed: true,
  },
  ruff: {
    name: "ruff",
    path: "/tools/ruff",
    version: "ruff 1.0",
    installed: true,
  },
};
const service = {
  name: "basedpyright",
  executable: inventory.languageServer.path,
  ready: true,
  semanticHighlighting: true,
  inlayHints: true,
  codeActions: true,
};
function uiHost(
  calls: any[],
  overrides: (input: any) => any = () => undefined,
) {
  return mockHost({
    requests: {
      "python.request": (input: any) => {
        calls.push(input);
        const custom = overrides(input);
        if (custom !== undefined) return custom;
        if (input.action === "problems")
          return { summary: { items: [], total: 0, truncated: false } };
        if (input.action === "toolsStatus")
          return { tools: inventory, languageServer: service };
        return { settings: defaults, languageServer: service };
      },
    },
  });
}
test("settings preview shows the exact install command and requires a second press", async () => {
  const calls: any[] = [];
  const host = uiHost(calls, (input) => {
    if (input.action === "prepareInstall")
      return {
        plan: {
          tool: "basedpyright",
          update: true,
          token: "confirmation",
          command: "uv tool install --upgrade basedpyright",
        },
      };
    if (input.action === "installTool")
      return {
        installation: {
          id: "job",
          tool: "basedpyright",
          state: "running",
          command: "uv tool install --upgrade basedpyright",
          stdout: "",
          stderr: "",
        },
      };
    if (input.action === "cancelInstall") return {};
  });
  const rendered = await mount(panel, { host });
  try {
    await rendered.press({ testId: "update-basedpyright" });
    assert.equal(calls.filter((c) => c.action === "installTool").length, 0);
    assert.ok(
      rendered.find({ type: "CodeView", label: "Review installation" }),
    );
    await rendered.press({ text: "Cancel" });
    assert.equal(calls.filter((c) => c.action === "installTool").length, 0);
    await rendered.press({ testId: "update-basedpyright" });
    await rendered.press({ text: "Confirm and install" });
    assert.deepEqual(
      calls.find((c) => c.action === "installTool"),
      {
        action: "installTool",
        tool: "basedpyright",
        token: "confirmation",
        locale: "en",
      },
    );
    assert.equal(rendered.find({ testId: "update-ruff" })?.disabled, true);
    await rendered.press({ text: "Cancel installation" });
    assert.equal(calls.at(-1).action, "cancelInstall");
    await rendered.post("python.installation", {
      id: "job",
      tool: "basedpyright",
      state: "failed",
      command: "uv tool install --upgrade basedpyright",
      stdout: "",
      stderr: "fixture failure",
    });
    assert.ok(rendered.find({ type: "CodeView", label: "Standard error" }));
    assert.deepEqual(rendered.errors, []);
    assert.deepEqual(rendered.warnings, []);
  } finally {
    rendered.unmount();
  }
});

test("settings keep dirty edits across refresh, validate inline, reset, and localize shortcuts", async () => {
  const calls: any[] = [];
  const host = uiHost(calls, (input) =>
    input.action === "settingsSave"
      ? { errors: { idleMinutes: "settingsNumber" } }
      : undefined,
  );
  const rendered = await mount(panel, { host });
  try {
    assert.equal(
      rendered.find({ type: "Input", label: "Language server path override" }),
      null,
    );
    await rendered.type(
      { type: "Input", label: "Idle exit minutes (1–60)" },
      "0",
      { replace: true },
    );
    assert.ok(rendered.find({ type: "Text", text: "Unsaved changes" }));
    await rendered.press({ label: "Refresh status and problems" });
    assert.equal(
      rendered.valueOf({ type: "Input", label: "Idle exit minutes (1–60)" }),
      "0",
    );
    await rendered.press({ text: "Save" });
    assert.ok(
      rendered.find({
        type: "Callout",
        label: "Check the highlighted settings",
      }),
    );
    await rendered.press({ text: "Restore defaults" });
    assert.equal(
      rendered.valueOf({ type: "Input", label: "Idle exit minutes (1–60)" }),
      "3",
    );
    assert.ok(rendered.find({ type: "Text", text: /Ctrl\+Shift\+Space/ }));
    assert.deepEqual(rendered.errors, []);
    assert.deepEqual(rendered.warnings, []);
  } finally {
    rendered.unmount();
  }
  const chinese = await mount(panel, { host: uiHost([]), locale: "zh-CN" });
  try {
    assert.ok(chinese.find({ testId: "update-basedpyright" }));
    await chinese.press({ label: "编辑转到定义快捷键" });
    assert.ok(chinese.find({ type: "Input", label: "转到定义快捷键" }));
    assert.deepEqual(chinese.errors, []);
    assert.deepEqual(chinese.warnings, []);
  } finally {
    chinese.unmount();
  }
});
