import path from "node:path";
import { statSync } from "node:fs";
import { spawn } from "node:child_process";
import { t } from "./i18n";
export function findRuff(
  options: {
    env?: NodeJS.ProcessEnv;
    platform?: NodeJS.Platform;
    isFile?: (p: string) => boolean;
    locale?: string;
  } = {},
) {
  const {
    env = process.env,
    platform = process.platform,
    isFile = (p: string) => {
      try {
        return statSync(p).isFile();
      } catch {
        return false;
      }
    },
    locale = "en",
  } = options;
  if (env.RUFF_BIN && isFile(env.RUFF_BIN)) return env.RUFF_BIN;
  const paths = (env.PATH || env.Path || "").split(
    platform === "win32" ? ";" : ":",
  );
  for (const directory of paths.filter(Boolean)) {
    const file = (platform === "win32" ? path.win32 : path.posix).join(
      directory.replace(/^"|"$/g, ""),
      platform === "win32" ? "ruff.exe" : "ruff",
    );
    if (isFile(file)) return file;
  }
  throw new Error(t(locale, "noRuff"));
}
export const ruffArgs = (file: string) => [
  "format",
  "--stdin-filename",
  file,
  "-",
];
export function formatWithRuff(
  file: string,
  text: string,
  locale = "en",
  options: { executable?: string; timeoutMs?: number; args?: string[] } = {},
): Promise<string> {
  const executable = options.executable || findRuff({ locale });
  return new Promise((resolve, reject) => {
    const child = spawn(executable, options.args || ruffArgs(file), {
      cwd: path.dirname(file),
      shell: false,
      windowsHide: true,
      stdio: "pipe",
    });
    let output = "",
      error = "",
      settled = false,
      failure: Error | undefined;
    const stop = (e: Error) => {
      failure ??= e;
      clearTimeout(timer);
      child.kill();
    };
    const finish = (e?: Error) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (e) reject(e);
      else {
        const bom = text.startsWith("\uFEFF") ? "\uFEFF" : "";
        resolve(
          bom +
            output
              .replace(/^\uFEFF/, "")
              .replace(/\r\n|\r|\n/g, text.includes("\r\n") ? "\r\n" : "\n"),
        );
      }
    };
    const timer = setTimeout(
      () => stop(new Error(t(locale, "ruffTimeout"))),
      options.timeoutMs ?? 10_000,
    );
    child.stdout.setEncoding("utf8").on("data", (chunk: string) => {
      output += chunk;
      if (output.length > 4_000_000) stop(new Error(t(locale, "renameLimit")));
    });
    child.stderr.setEncoding("utf8").on("data", (chunk: string) => {
      error = (error + chunk).slice(0, 8192);
    });
    child.on("error", (e) => {
      failure ??= new Error(t(locale, "ruffFailed") + " " + e.message);
    });
    child.stdin.on("error", (e) => {
      failure ??= new Error(
        t(locale, "ruffFailed") + " " + (error || e.message),
      );
    });
    child.on("close", (code) =>
      finish(
        failure ||
          (code === 0
            ? undefined
            : new Error(
                t(locale, "ruffFailed") + " " + code + "\n" + error.trim(),
              )),
      ),
    );
    child.stdin.end(text);
  });
}
