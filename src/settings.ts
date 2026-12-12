/** Shared by the worker, components panel and editor. Stored under `settings`. */
export const defaults = {
  pyrightPath: "",
  ruffPath: "",
  semanticHighlighting: true,
  inlayHints: true,
  diagnostics: true,
  completion: true,
  maxRoots: 2,
  idleMinutes: 3,
};
export type Settings = typeof defaults;
export type LanguageServerStatus = {
  name: string;
  executable: string;
  ready: boolean;
  semanticHighlighting: boolean;
  inlayHints: boolean;
};
export type SettingsErrors = Partial<Record<keyof Settings, string>>;
export function normalizeSettings(value: unknown): Settings {
  const source =
    value && typeof value === "object"
      ? (value as Record<string, unknown>)
      : {};
  const out = { ...defaults };
  for (const k of ["pyrightPath", "ruffPath"] as const)
    if (typeof source[k] === "string") out[k] = source[k].trim();
  for (const k of [
    "semanticHighlighting",
    "inlayHints",
    "diagnostics",
    "completion",
  ] as const)
    if (typeof source[k] === "boolean") out[k] = source[k];
  for (const [k, max] of [
    ["maxRoots", 3],
    ["idleMinutes", 60],
  ] as const) {
    const n = source[k];
    if (typeof n === "number" && Number.isInteger(n))
      out[k] = Math.max(1, Math.min(max, n));
  }
  return out;
}
/** Saving rejects invalid numbers rather than silently clamping user input. */
export function settingsErrors(value: Record<string, unknown>): SettingsErrors {
  const errors: SettingsErrors = {};
  for (const [key, max] of [
    ["maxRoots", 3],
    ["idleMinutes", 60],
  ] as const) {
    const n =
      typeof value[key] === "string" && value[key] !== ""
        ? Number(value[key])
        : value[key];
    if (typeof n !== "number" || !Number.isInteger(n) || n < 1 || n > max)
      errors[key] = "settingsNumber";
  }
  return errors;
}
