import {
  defaultKeybindings,
  normalizeKeybindings,
  keybindingErrors,
  type KeybindingErrors,
} from "./keybindings";
import { isUiLanguage, type UiLanguage } from "./i18n";
/** Shared by the worker, components panel and editor. Stored under `settings`. */
export const defaults = {
  uiLanguage: "auto" as UiLanguage,
  pyrightPath: "",
  ruffPath: "",
  semanticHighlighting: true,
  inlayHints: true,
  diagnostics: true,
  completion: true,
  maxRoots: 2,
  idleMinutes: 3,
  keybindings: { ...defaultKeybindings },
};
export type Settings = typeof defaults;
export type LanguageServerStatus = {
  name: string;
  executable: string;
  ready: boolean;
  semanticHighlighting: boolean;
  inlayHints: boolean;
};
export type SettingsErrors = Partial<
  Record<Exclude<keyof Settings, "keybindings">, string>
> & { keybindings?: KeybindingErrors };
export function normalizeSettings(
  value: unknown,
  platform = "win32",
): Settings {
  const source =
    value && typeof value === "object"
      ? (value as Record<string, unknown>)
      : {};
  const out = {
    ...defaults,
    keybindings: normalizeKeybindings(source.keybindings, platform).keybindings,
  };
  if (isUiLanguage(source.uiLanguage)) out.uiLanguage = source.uiLanguage;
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
export function settingsErrors(
  value: Record<string, unknown>,
  platform = "win32",
): SettingsErrors {
  const errors: SettingsErrors = {};
  if ("uiLanguage" in value && !isUiLanguage(value.uiLanguage))
    errors.uiLanguage = "settingsLanguage";
  if ("keybindings" in value) {
    const issues = keybindingErrors(value.keybindings, platform);
    if (Object.keys(issues).length) errors.keybindings = issues;
  }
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
