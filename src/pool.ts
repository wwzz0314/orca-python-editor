/** A small LRU with real process disposal; creating a resource is synchronous and atomic. */
export class RootPool<T extends { stopped: boolean; dispose(): void }> {
  private entries = new Map<string, { value: T; used: number }>();
  private timer?: ReturnType<typeof setTimeout>;
  constructor(
    public limit = 2,
    public idleMs = 180_000,
    private clock = Date.now,
  ) {}
  configure(limit: number, idleMs: number) {
    this.limit = Math.max(1, Math.min(3, Math.floor(limit)));
    this.idleMs = Math.max(60_000, Math.min(3_600_000, idleMs));
    while (this.entries.size > this.limit)
      this.remove(this.entries.keys().next().value!);
    this.sweep();
    this.schedule();
  }
  acquire(root: string, create: () => T): { value: T; fresh: boolean } {
    this.sweep();
    const existing = this.entries.get(root);
    if (existing && !existing.value.stopped) {
      this.entries.delete(root);
      this.entries.set(root, { value: existing.value, used: this.clock() });
      this.schedule();
      return { value: existing.value, fresh: false };
    }
    if (existing) this.remove(root);
    while (this.entries.size >= this.limit)
      this.remove(this.entries.keys().next().value!);
    const value = create();
    this.entries.set(root, { value, used: this.clock() });
    this.schedule();
    return { value, fresh: true };
  }
  peek(root: string) {
    return this.entries.get(root)?.value;
  }
  roots() {
    return [...this.entries.keys()];
  }
  private remove(root: string) {
    const entry = this.entries.get(root);
    this.entries.delete(root);
    entry?.value.dispose();
  }
  sweep() {
    for (const [root, entry] of this.entries)
      if (entry.value.stopped || this.clock() - entry.used >= this.idleMs)
        this.remove(root);
  }
  private schedule() {
    clearTimeout(this.timer);
    if (!this.entries.size) return;
    const next = Math.min(
      ...[...this.entries.values()].map((e) => e.used + this.idleMs),
    );
    this.timer = setTimeout(
      () => {
        this.sweep();
        this.schedule();
      },
      Math.max(1, next - this.clock()),
    );
    this.timer.unref?.();
  }
  clear() {
    clearTimeout(this.timer);
    for (const root of this.roots()) this.remove(root);
  }
}

export { largeDocument } from "./limits";
