export type Position = { line: number; character: number };
export type Range = { start: Position; end: Position };
export type Location = { uri: string; range: Range };
export type Request = { action: string; [key: string]: any };
export type Reply = { [key: string]: any };
declare module "orca" {
  interface PluginRequests {
    "python.request": { input: Request; output: Reply };
  }
  interface PluginPanelEvents {
    "python.command":
      | { action: import("./editorActions").EditorAction }
      | {
          action: "recordKey";
          target: import("./keybindings").ShortcutAction;
          token: string;
        }
      | { action: "cancelRecord"; token: string };
    "python.keyRecording": {
      target: import("./keybindings").ShortcutAction;
      state: "started" | "cancelled" | "saved" | "error";
      binding?: string;
      message?: string;
    };
    "python.editorActionsState": import("./editorActions").EditorActionsState;
    "python.installation": import("./tools").Installation;
    "python.tools": import("./tools").ToolInventory;
    "python.settings": {
      settings: import("./settings").Settings;
      keybindingWarnings?: import("./keybindings").ShortcutAction[];
    };
    "python.languageServer": import("./settings").LanguageServerStatus;
    "python.problems": import("./problems").ProblemSummary;
    "python.draftCheck": { token: string; paths: string[] };
    "python.draftRelease": { token: string };
    "python.diagnostics": {
      path: string;
      diagnostics: any[];
      version?: number;
    };
    "python.reveal": { path: string; position: Position; token: string };
    "python.status": { message: string; key?: import("./i18n").MessageKey };
    "python.typography": import("./typography").Typography;
  }
}
