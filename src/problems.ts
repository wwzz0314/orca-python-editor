import path from "node:path";
import { contains, key, uri } from "./paths";
export type Problem = {
  uri: string;
  path: string;
  relativePath: string;
  range: any;
  message: string;
  severity: number;
  source: string;
};
export type ProblemSummary = {
  items: Problem[];
  total: number;
  truncated: boolean;
};
export class Problems {
  private files = new Map<
    string,
    {
      root: string;
      path: string;
      diagnostics: any[];
      count: number;
      version?: number;
    }
  >();
  private evicted = false;
  set(root: string, file: string, diagnostics: any[], version?: number) {
    if (!contains(root, file)) return;
    const previous = this.files.get(key(file));
    if (
      version !== undefined &&
      previous?.version !== undefined &&
      version < previous.version
    )
      return;
    this.files.delete(key(file));
    const bounded = diagnostics
      .filter((d) => d?.range?.start && typeof d.message === "string")
      .slice(0, 200)
      .map((d) => ({
        range: d.range,
        message: d.message.slice(0, 2000),
        severity: d.severity || 1,
        source: String(d.source || "Pyright").slice(0, 80),
      }));
    if (diagnostics.length)
      this.files.set(key(file), {
        root,
        path: file,
        diagnostics: bounded,
        count: diagnostics.length,
        version,
      });
    while (
      this.files.size > 100 ||
      [...this.files.values()].reduce((n, f) => n + f.diagnostics.length, 0) >
        2000
    ) {
      this.files.delete(this.files.keys().next().value!);
      this.evicted = true;
    }
  }
  summary(): ProblemSummary {
    const all = [...this.files.values()].flatMap((f) =>
      f.diagnostics
        .filter((d) => d?.range?.start && typeof d.message === "string")
        .map((d): Problem => ({
          uri: uri(f.path),
          path: f.path,
          relativePath: path.relative(f.root, f.path).replace(/\\/g, "/"),
          range: d.range,
          message: d.message.slice(0, 2000),
          severity: d.severity || 1,
          source: d.source || "Pyright",
        })),
    );
    all.sort(
      (a, b) =>
        a.severity - b.severity ||
        a.relativePath.localeCompare(b.relativePath) ||
        a.range.start.line - b.range.start.line,
    );
    const items: Problem[] = [];
    let size = 100;
    for (const item of all) {
      size += Buffer.byteLength(JSON.stringify(item), "utf8") + 1;
      if (size > 180_000 || items.length === 500) break;
      items.push(item);
    }
    const total = [...this.files.values()].reduce((n, f) => n + f.count, 0);
    return { items, total, truncated: items.length < total || this.evicted };
  }
  clear() {
    this.files.clear();
    this.evicted = false;
  }
  removeRoot(root: string) {
    for (const [id, file] of this.files)
      if (key(file.root) === key(root)) this.files.delete(id);
  }
}
