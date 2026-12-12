import { statSync } from "node:fs";
import path from "node:path";
import { t } from "./i18n";

/** Injectable platform/environment/filesystem keep discovery tests independent of the host. */
export function findPyright(
  options: {
    platform?: string;
    env?: Record<string, string | undefined>;
    isFile?: (file: string) => boolean;
    locale?: string;
  } = {},
): string {
  const platform = options.platform ?? process.platform;
  const env = options.env ?? process.env;
  const paths = platform === "win32" ? path.win32 : path.posix;
  const isFile =
    options.isFile ??
    ((file: string) => {
      try {
        return statSync(file).isFile();
      } catch {
        return false;
      }
    });
  const unquote = (value: string) => value.replace(/^"(.*)"$/, "$1");
  const candidates = env.PYRIGHT_LANGSERVER
    ? [unquote(env.PYRIGHT_LANGSERVER)]
    : [];
  const searchPath = env.PATH ?? env.Path ?? "";
  for (const raw of searchPath.split(platform === "win32" ? ";" : ":")) {
    if (!raw) continue;
    for (const name of platform === "win32"
      ? ["pyright-langserver.cmd", "pyright-langserver.exe"]
      : ["pyright-langserver"])
      candidates.push(paths.join(unquote(raw), name));
  }
  const found = candidates.find(isFile);
  if (!found) throw new Error(t(options.locale, "noPyright"));
  return found;
}

export function spawnCommand(executable: string, platform = process.platform) {
  const shell = platform === "win32" && /\.cmd$/i.test(executable);
  // cmd.exe expands percent and exclamation marks even inside quotes. Refuse rather than
  // execute a different path. Ordinary spaces, parentheses and ampersands are quoted safely.
  if (shell && /["\r\n%!]/.test(executable))
    throw new Error(
      "The Pyright .cmd path contains unsupported shell characters. Use a .exe launcher or another install path.",
    );
  return {
    command: shell ? `"${executable}" --stdio` : executable,
    args: shell ? [] : ["--stdio"],
    shell,
  };
}
