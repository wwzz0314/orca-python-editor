import type { Position } from "./protocol";
import { key } from "./paths";

export function locate(candidates: string[]) {
  const files = [...new Set(candidates)];
  return files.length === 1
    ? { state: "resolved" as const, path: files[0] }
    : {
        state: files.length ? ("ambiguous" as const) : ("no-file" as const),
        candidates: files,
      };
}

/** Keep a cold target's reveal until its own frame acknowledges the exact token. */
export class PendingReveals {
  private entries = new Map<
    string,
    { position: Position; token: string; created: number }
  >();
  set(file: string, position: Position) {
    const jump = { position, token: crypto.randomUUID(), created: Date.now() };
    this.entries.set(key(file), jump);
    return jump;
  }
  get(file: string) {
    return this.entries.get(key(file)) ?? null;
  }
  ack(file: string, token: string) {
    if (this.get(file)?.token === token) this.entries.delete(key(file));
  }
  snapshot() {
    return [...this.entries.entries()];
  }
  clear() {
    this.entries.clear();
  }
}
