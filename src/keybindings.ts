import { editorActionItems, type EditorAction } from "./editorActions";

export type ShortcutAction = Exclude<EditorAction, "diagnostics">;
export const shortcutActions = editorActionItems.filter(
  (
    item,
  ): item is Extract<
    (typeof editorActionItems)[number],
    { id: ShortcutAction }
  > => item.id !== "diagnostics",
);
export type Keybindings = Record<ShortcutAction, string>;
export const defaultKeybindings: Keybindings = {
  definition: "F12",
  references: "Shift+F12",
  outline: "Mod+Shift+O",
  rename: "F2",
  format: "Mod+Alt+F",
  codeActions: "Alt+Enter",
};
export type KeybindingIssue = {
  kind: "invalid" | "duplicate";
  conflict?: ShortcutAction;
};
export type KeybindingErrors = Partial<Record<ShortcutAction, KeybindingIssue>>;
const aliases: Record<string, string> = {
  mod: "Mod",
  ctrl: "Ctrl",
  control: "Ctrl",
  cmd: "Meta",
  command: "Meta",
  meta: "Meta",
  alt: "Alt",
  option: "Alt",
  shift: "Shift",
};
const named = [
  "Enter",
  "Tab",
  "Space",
  "Backspace",
  "Delete",
  "Insert",
  "Home",
  "End",
  "PageUp",
  "PageDown",
  "ArrowUp",
  "ArrowDown",
  "ArrowLeft",
  "ArrowRight",
  "Escape",
  "Plus",
  "Minus",
];
const punctuation = /^[.,/;\[\]'\\`=]$/;
export function browserPlatform(): string {
  return typeof navigator !== "undefined" &&
    /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent)
    ? "darwin"
    : "win32";
}
export function parseKeybinding(input: unknown, platform = "win32") {
  if (typeof input !== "string" || !input.trim() || input.length > 80)
    return null;
  const parts = input
    .trim()
    .split("+")
    .map((part) => part.trim());
  if (parts.some((part) => !part)) return null;
  const raw = parts.pop()!;
  const key = /^[a-z0-9]$/i.test(raw)
    ? raw.toUpperCase()
    : /^F(?:[1-9]|1\d|2[0-4])$/i.test(raw)
      ? raw.toUpperCase()
      : named.find((name) => name.toLowerCase() === raw.toLowerCase()) ||
        (punctuation.test(raw) ? raw : "");
  if (!key) return null;
  const modifiers = parts.map((part) => aliases[part.toLowerCase()]);
  if (
    modifiers.some((part) => !part) ||
    new Set(modifiers).size !== modifiers.length
  )
    return null;
  const order = ["Mod", "Ctrl", "Meta", "Alt", "Shift"];
  modifiers.sort((a, b) => order.indexOf(a!) - order.indexOf(b!));
  const physical = modifiers.map((modifier) =>
    modifier === "Mod" ? (platform === "darwin" ? "Meta" : "Ctrl") : modifier!,
  );
  if (new Set(physical).size !== physical.length) return null;
  physical.sort(
    (a, b) =>
      ["Ctrl", "Meta", "Alt", "Shift"].indexOf(a) -
      ["Ctrl", "Meta", "Alt", "Shift"].indexOf(b),
  );
  const cmKey =
    key === "Space"
      ? "Space"
      : key === "Plus"
        ? "+"
        : key === "Minus"
          ? "-"
          : /^[A-Z]$/.test(key)
            ? key.toLowerCase()
            : key;
  return {
    value: [...modifiers, key].join("+"),
    identity: [...physical, key].join("+"),
    label: [
      ...physical.map((modifier) => (modifier === "Meta" ? "Cmd" : modifier)),
      key,
    ].join("+"),
    codeMirror: [
      ...physical.map((modifier) => (modifier === "Meta" ? "Cmd" : modifier)),
      cmKey,
    ].join("-"),
  };
}
export function keybindingErrors(
  value: unknown,
  platform = "win32",
): KeybindingErrors {
  const source =
    value && typeof value === "object"
      ? (value as Record<string, unknown>)
      : {};
  const errors: KeybindingErrors = {},
    seen = new Map<string, ShortcutAction>();
  for (const { id } of shortcutActions) {
    const parsed = parseKeybinding(source[id], platform);
    if (!parsed) {
      errors[id] = { kind: "invalid" };
      continue;
    }
    const other = seen.get(parsed.identity);
    if (other) {
      errors[id] = { kind: "duplicate", conflict: other };
      errors[other] = { kind: "duplicate", conflict: id };
    } else seen.set(parsed.identity, id);
  }
  return errors;
}
export function normalizeKeybindings(value: unknown, platform = "win32") {
  const source =
    value && typeof value === "object"
      ? (value as Record<string, unknown>)
      : {};
  const keybindings = { ...defaultKeybindings },
    recovered = new Set<ShortcutAction>();
  for (const { id } of shortcutActions) {
    const parsed = parseKeybinding(source[id], platform);
    if (parsed) keybindings[id] = parsed.value;
    else recovered.add(id);
  }
  // A restored default can conflict with another custom key, so resolve until all six are unique.
  for (let n = 0; n < shortcutActions.length; n++) {
    const errors = keybindingErrors(keybindings, platform);
    if (!Object.keys(errors).length) break;
    for (const { id } of shortcutActions)
      if (errors[id]) {
        keybindings[id] = defaultKeybindings[id];
        recovered.add(id);
      }
  }
  return { keybindings, recovered: [...recovered] };
}
export function keybindingFromEvent(
  event: Pick<
    KeyboardEvent,
    "key" | "ctrlKey" | "metaKey" | "altKey" | "shiftKey"
  >,
  platform = "win32",
) {
  const key =
    event.key === " "
      ? "Space"
      : event.key === "+"
        ? "Plus"
        : event.key === "-"
          ? "Minus"
          : event.key;
  const modifiers = [
    event.ctrlKey ? (platform === "darwin" ? "Ctrl" : "Mod") : "",
    event.metaKey ? (platform === "darwin" ? "Mod" : "Meta") : "",
    event.altKey ? "Alt" : "",
    event.shiftKey ? "Shift" : "",
  ].filter(Boolean);
  return parseKeybinding([...modifiers, key].join("+"), platform);
}
export function possibleGlobalConflict(
  value: string,
  platform = "win32",
): boolean {
  const identity = parseKeybinding(value, platform)?.identity;
  const primary = platform === "darwin" ? "Meta" : "Ctrl";
  return (
    !!identity &&
    [
      primary + "+W",
      primary + "+Shift+P",
      primary + "+P",
      primary + "+Q",
      "Alt+F4",
    ].includes(identity)
  );
}
