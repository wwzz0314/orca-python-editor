import { spawn } from "node:child_process";
import { statSync } from "node:fs";
import { homedir } from "node:os";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { findPyright } from "./launch";
import { findRuff } from "./ruff";
import { t } from "./i18n";
import type { Settings } from "./settings";

export type ToolName = "basedpyright" | "ruff";
export type ToolInfo = {
  name: string;
  path: string;
  version: string;
  installed: boolean;
};
export type ToolInventory = { languageServer: ToolInfo; ruff: ToolInfo };
export type InstallPlan = {
  token: string;
  tool: ToolName;
  command: string;
  update: boolean;
};
export type Installation = {
  id: string;
  tool: ToolName;
  state: "running" | "succeeded" | "failed" | "cancelled" | "timedOut";
  command: string;
  stdout: string;
  stderr: string;
  exitCode?: number;
};
type Command = { executable: string; args: string[] };
type RunResult = {
  code: number;
  stdout: string;
  stderr: string;
  stopped?: "cancelled" | "timedOut";
};
export type RunOptions = {
  signal?: AbortSignal;
  timeoutMs?: number;
  onOutput?: (stdout: string, stderr: string) => void;
  env?: NodeJS.ProcessEnv;
};
const clean = (s: string) =>
  s
    .replace(/\x1b\[[0-?]*[ -/]*[@-~]/g, "")
    .replace(/[\x00-\x08\x0b-\x1f\x7f]/g, "");
const bounded = (s: string) => clean(s).slice(-12_000);
const isFile = (file: string) => {
  try {
    return statSync(file).isFile();
  } catch {
    return false;
  }
};

/** Only fixed arguments and discovered executables reach a Windows command wrapper. */
export function toolCommand(command: Command, platform = process.platform) {
  if (platform !== "win32" || !/\.(cmd|bat)$/i.test(command.executable))
    return { command: command.executable, args: command.args, shell: false };
  if (
    /["\r\n%!]/.test(command.executable) ||
    command.args.some((a) => !/^[\w.@/=-]+$/.test(a))
  )
    throw new Error("Unsafe command wrapper path or argument");
  return {
    command: `"${command.executable}" ${command.args.join(" ")}`,
    args: [],
    shell: true,
  };
}

/** Bounded output, no stdin, a deadline, and cancellation of the complete process tree. */
export function runTool(
  command: Command,
  options: RunOptions = {},
): Promise<RunResult> {
  return new Promise((resolve, reject) => {
    const launch = toolCommand(command);
    const child = spawn(launch.command, launch.args, {
      shell: launch.shell,
      windowsHide: true,
      cwd: homedir(),
      env: options.env,
      detached: process.platform !== "win32",
      stdio: ["ignore", "pipe", "pipe"],
    });
    let stdout = "",
      stderr = "",
      stopped: RunResult["stopped"],
      done = false;
    let forceTimer: ReturnType<typeof setTimeout> | undefined;
    const kill = (force = false) => {
      if (!child.pid) return;
      if (process.platform === "win32") {
        const killer = spawn(
          path.join(
            process.env.SystemRoot || "C:\\Windows",
            "System32",
            "taskkill.exe",
          ),
          ["/PID", String(child.pid), "/T", "/F"],
          { windowsHide: true, stdio: "ignore" },
        );
        killer.on("error", () => child.kill());
      } else {
        try {
          process.kill(-child.pid, force ? "SIGKILL" : "SIGTERM");
        } catch {
          child.kill();
        }
      }
    };
    const stop = (reason: NonNullable<RunResult["stopped"]>) => {
      if (done || stopped) return;
      stopped = reason;
      kill();
      forceTimer = setTimeout(() => kill(true), 1000);
      forceTimer.unref();
    };
    const abort = () => stop("cancelled");
    const timer = setTimeout(() => stop("timedOut"), options.timeoutMs ?? 5000);
    options.signal?.addEventListener("abort", abort, { once: true });
    const finish = (code: number) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      clearTimeout(forceTimer);
      options.signal?.removeEventListener("abort", abort);
      resolve({ code, stdout, stderr, ...(stopped ? { stopped } : {}) });
    };
    child.stdout.setEncoding("utf8").on("data", (data: string) => {
      stdout = bounded(stdout + data);
      options.onOutput?.(stdout, stderr);
    });
    child.stderr.setEncoding("utf8").on("data", (data: string) => {
      stderr = bounded(stderr + data);
      options.onOutput?.(stdout, stderr);
    });
    child.on("error", (error) => {
      stderr = bounded(stderr + error.message);
      finish(-1);
    });
    child.on("close", (code) => finish(code ?? -1));
    if (options.signal?.aborted) abort();
  });
}

/** No install runs until a short-lived preview token is confirmed by its requesting panel. */
export class ToolManager {
  private env: NodeJS.ProcessEnv;
  private plans = new Map<
    string,
    { plan: InstallPlan; command: Command; owner: string; expires: number }
  >();
  private controller?: AbortController;
  private disposed = false;
  private inventoryPromise?: Promise<ToolInventory>;
  state: Installation | null = null;
  constructor(
    private changed: (installation: Installation) => void,
    private run = runTool,
    env = process.env,
  ) {
    this.env = { ...env, PATH: env.PATH || env.Path || "" };
    // Known user tool locations remain discoverable before the desktop inherits a new PATH.
    this.addDirectory(
      env.UV_TOOL_BIN_DIR || path.join(homedir(), ".local", "bin"),
    );
    if (process.platform === "win32" && env.APPDATA) {
      for (let minor = 8; minor <= 16; minor++)
        this.addDirectory(
          path.join(env.APPDATA, "Python", `Python3${minor}`, "Scripts"),
        );
      this.addDirectory(path.join(env.APPDATA, "npm"));
    }
  }
  private addDirectory(directory: string) {
    const dirs = (this.env.PATH || "").split(path.delimiter);
    if (!dirs.includes(directory))
      this.env.PATH = [...dirs, directory].join(path.delimiter);
  }
  private executable(name: string): string | undefined {
    for (const directory of (this.env.PATH || "")
      .split(path.delimiter)
      .filter(Boolean))
      for (const suffix of process.platform === "win32"
        ? [".exe", ".cmd", ".bat", ""]
        : [""]) {
        const file = path.join(directory.replace(/^"|"$/g, ""), name + suffix);
        if (isFile(file)) return file;
      }
    return undefined;
  }
  findServer(locale?: string) {
    return findPyright({ env: this.env, locale });
  }
  async pythonVersion(
    root?: string,
    signal?: AbortSignal,
  ): Promise<string | null> {
    const local = root
      ? path.join(
          root,
          ".venv",
          process.platform === "win32" ? "Scripts" : "bin",
          process.platform === "win32" ? "python.exe" : "python",
        )
      : "";
    const executable =
      (local && isFile(local) ? local : undefined) ||
      this.executable("python3") ||
      this.executable("python");
    if (!executable || /[\\/]Microsoft[\\/]WindowsApps[\\/]/i.test(executable))
      return null;
    const result = await this.run(
      { executable, args: ["--version"] },
      { env: this.env, signal, timeoutMs: 3000 },
    );
    return result.code === 0
      ? /\bPython \d+\.\d+(?:\.\d+)?\b/.exec(
          result.stdout || result.stderr,
        )?.[0] || null
      : null;
  }
  findFormatter(locale?: string) {
    return findRuff({ env: this.env, locale });
  }
  private async version(executable: string, server = false): Promise<string> {
    const cli = server
      ? executable.replace(/-langserver(?=(?:\.exe|\.cmd|\.bat)?$)/i, "")
      : executable;
    if (!isFile(cli)) return "";
    const result = await this.run(
      { executable: cli, args: ["--version"] },
      { env: this.env },
    );
    return result.code === 0
      ? clean(result.stdout || result.stderr)
          .trim()
          .split(/\r?\n/)[0]!
          .slice(0, 160)
      : "";
  }
  async status(
    settings: Pick<Settings, "pyrightPath" | "ruffPath">,
  ): Promise<ToolInventory> {
    // Share concurrent refreshes; commands are read-only and each has a five-second deadline.
    if (this.inventoryPromise) return this.inventoryPromise;
    this.inventoryPromise = (async () => {
      let server = settings.pyrightPath,
        ruff = settings.ruffPath;
      if (!server)
        try {
          server = this.findServer();
        } catch {}
      if (!ruff)
        try {
          ruff = this.findFormatter();
        } catch {}
      const [serverVersion, ruffVersion] = await Promise.all([
        server ? this.version(server, true) : "",
        ruff ? this.version(ruff) : "",
      ]);
      return {
        languageServer: {
          name: server
            ? /basedpyright/i.test(server)
              ? "basedpyright"
              : "pyright"
            : "",
          path: server,
          version: serverVersion,
          installed: !!server && isFile(server),
        },
        ruff: {
          name: "ruff",
          path: ruff,
          version: ruffVersion,
          installed: !!ruff && isFile(ruff),
        },
      };
    })();
    try {
      return await this.inventoryPromise;
    } finally {
      this.inventoryPromise = undefined;
    }
  }
  async prepare(
    tool: unknown,
    update: boolean,
    owner: string,
    locale?: string,
  ): Promise<InstallPlan> {
    if (tool !== "basedpyright" && tool !== "ruff")
      throw new Error(t(locale, "invalidTool"));
    if (this.controller) throw new Error(t(locale, "installBusy"));
    let command: Command | undefined;
    const uv = this.executable("uv");
    if (uv)
      command = {
        executable: uv,
        args: ["tool", "install", ...(update ? ["--upgrade"] : []), tool],
      };
    else {
      const python = this.executable("python") || this.executable("python3");
      if (
        python &&
        (
          await this.run(
            { executable: python, args: ["-m", "pip", "--version"] },
            { env: this.env },
          )
        ).code === 0
      )
        command = {
          executable: python,
          args: [
            "-m",
            "pip",
            "install",
            "--user",
            ...(update ? ["--upgrade"] : []),
            tool,
          ],
        };
      else if (tool === "basedpyright") {
        const npm = this.executable("npm");
        if (npm)
          command = { executable: npm, args: ["install", "--global", tool] };
      }
    }
    if (!command) throw new Error(t(locale, "noInstaller"));
    // Validate quoting before showing a command that could never be executed safely.
    toolCommand(command);
    const plan: InstallPlan = {
      token: randomUUID(),
      tool,
      update,
      command: `"${command.executable}" ${command.args.join(" ")}`,
    };
    for (const [token, entry] of this.plans)
      if (entry.owner === owner || entry.expires < Date.now())
        this.plans.delete(token);
    this.plans.set(plan.token, {
      plan,
      command,
      owner,
      expires: Date.now() + 120_000,
    });
    return plan;
  }
  start(
    token: unknown,
    tool: unknown,
    owner: string,
    locale?: string,
  ): Installation {
    if (this.disposed) throw new Error(t(locale, "installExpired"));
    if (this.controller) throw new Error(t(locale, "installBusy"));
    const entry = typeof token === "string" ? this.plans.get(token) : undefined;
    if (
      !entry ||
      entry.owner !== owner ||
      entry.plan.tool !== tool ||
      entry.expires < Date.now()
    )
      throw new Error(t(locale, "installExpired"));
    this.plans.clear();
    const controller = new AbortController();
    this.controller = controller;
    const state: Installation = {
      id: randomUUID(),
      tool: entry.plan.tool,
      state: "running",
      command: entry.plan.command,
      stdout: "",
      stderr: "",
    };
    this.state = state;
    this.changed({ ...state });
    let lastPost = 0;
    void this.run(entry.command, {
      signal: controller.signal,
      timeoutMs: 300_000,
      env: {
        ...this.env,
        PIP_NO_INPUT: "1",
        UV_NO_PROGRESS: "1",
        NO_COLOR: "1",
        npm_config_yes: "true",
      },
      onOutput: (stdout, stderr) => {
        state.stdout = stdout;
        state.stderr = stderr;
        if (Date.now() - lastPost >= 250 && !this.disposed) {
          lastPost = Date.now();
          this.changed({ ...state });
        }
      },
    })
      .then(async (result) => {
        state.stdout = result.stdout;
        state.stderr = result.stderr;
        state.exitCode = result.code;
        state.state =
          result.stopped || (result.code === 0 ? "succeeded" : "failed");
        // uv may have a configured bin directory; pip has an interpreter-specific user base.
        if (state.state === "succeeded") {
          const uv = this.executable("uv");
          if (uv && entry.command.executable === uv) {
            const bin = await this.run(
              { executable: uv, args: ["tool", "dir", "--bin"] },
              { env: this.env },
            );
            if (bin.code === 0 && path.isAbsolute(bin.stdout.trim()))
              this.addDirectory(bin.stdout.trim());
          } else if (entry.command.args[0] === "-m") {
            const base = await this.run(
              {
                executable: entry.command.executable,
                args: ["-m", "site", "--user-base"],
              },
              { env: this.env },
            );
            if (base.code === 0 && path.isAbsolute(base.stdout.trim()))
              this.addDirectory(
                path.join(
                  base.stdout.trim(),
                  process.platform === "win32" ? "Scripts" : "bin",
                ),
              );
          } else {
            const prefix = await this.run(
              {
                executable: entry.command.executable,
                args: ["prefix", "--global"],
              },
              { env: this.env },
            );
            if (prefix.code === 0 && path.isAbsolute(prefix.stdout.trim()))
              this.addDirectory(
                process.platform === "win32"
                  ? prefix.stdout.trim()
                  : path.join(prefix.stdout.trim(), "bin"),
              );
          }
        }
      })
      .catch((error) => {
        state.state = "failed";
        state.stderr = bounded(state.stderr + String(error));
      })
      .finally(() => {
        if (this.controller === controller) this.controller = undefined;
        if (!this.disposed) this.changed({ ...state });
      });
    return { ...state };
  }
  cancel(id: unknown) {
    if (this.state?.state === "running" && id === this.state.id)
      this.controller?.abort();
  }
  dispose() {
    this.disposed = true;
    this.plans.clear();
    this.controller?.abort();
  }
}
