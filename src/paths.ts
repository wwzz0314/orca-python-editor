import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
export const key = (file: string) =>
  process.platform === "win32"
    ? path.resolve(file).toLowerCase()
    : path.resolve(file);
export function contains(root: string, file: string): boolean {
  const rel = path.relative(key(root), key(file));
  return (
    rel === "" ||
    (!rel.startsWith(".." + path.sep) && rel !== ".." && !path.isAbsolute(rel))
  );
}
export const uri = (file: string, platform: string = process.platform) =>
  pathToFileURL(
    (platform === "win32" ? path.win32 : path.posix).resolve(file),
    { windows: platform === "win32" },
  ).href;
export function fromUri(
  value: string,
  platform: string = process.platform,
): string {
  if (!value.startsWith("file:"))
    throw new Error("Only local file definitions are supported: " + value);
  return fileURLToPath(value, { windows: platform === "win32" });
}
export function workspaceFor<
  T extends { path: string; hostId?: string | null },
>(rows: T[], file: string): T | undefined {
  return rows
    .filter(
      (w) => (!w.hostId || w.hostId === "local") && contains(w.path, file),
    )
    .sort((a, b) => b.path.length - a.path.length)[0];
}
