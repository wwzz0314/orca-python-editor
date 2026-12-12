import type { MessageKey } from "./i18n";

// The menu and palette share action ids; shortcut settings stay local to CodeMirror.
export const editorActionItems = [
  { id: "definition", shortcut: "F12", key: "F12" },
  { id: "references", shortcut: "Shift+F12", key: "Shift-F12" },
  { id: "outline", shortcut: "Ctrl+Shift+O", key: "Mod-Shift-o" },
  { id: "rename", shortcut: "F2", key: "F2" },
  { id: "format", shortcut: "Ctrl+Alt+F", key: "Mod-Alt-f" },
  { id: "codeActions", shortcut: "Alt+Enter", key: "Alt-Enter" },
  { id: "diagnostics", shortcut: "", key: "" },
] as const;
export type EditorAction = (typeof editorActionItems)[number]["id"];
export type ActionState = {
  connected: boolean;
  readOnly: boolean;
  large: boolean;
  languageService?: boolean;
  formatter?: boolean;
};
export type EditorActionsState = {
  active: boolean;
  path?: string;
  unavailable: Partial<Record<EditorAction, MessageKey>>;
};
export function isEditorAction(value: unknown): value is EditorAction {
  return editorActionItems.some((item) => item.id === value);
}
export function actionUnavailable(
  action: EditorAction,
  state: ActionState,
): MessageKey | undefined {
  if (!state.connected) return "notConnected";
  if (["rename", "format", "codeActions"].includes(action) && state.readOnly)
    return "readOnly";
  if (state.large && action !== "definition" && action !== "diagnostics")
    return "largeFile";
  if (action === "format")
    return state.formatter === false ? "noRuff" : undefined;
  if (action !== "diagnostics" && state.languageService === false)
    return "noLanguageService";
  return undefined;
}

// Pure geometry also covers tiny viewports, where the menu scrolls instead of overflowing.
export function menuPosition(
  x: number,
  y: number,
  width: number,
  height: number,
  viewportWidth: number,
  viewportHeight: number,
) {
  const edge = 4;
  return {
    left: Math.max(
      edge,
      Math.min(
        x + width > viewportWidth - edge ? x - width : x,
        viewportWidth - width - edge,
      ),
    ),
    top: Math.max(
      edge,
      Math.min(
        y + height > viewportHeight - edge ? y - height : y,
        viewportHeight - height - edge,
      ),
    ),
  };
}
