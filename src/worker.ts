import type { OrcaWorkerApi, PanelRequestContext } from "orca/worker";
import type { Request, Reply, Position } from "./protocol";
import path from "node:path";
import { readdir, readFile, realpath, stat } from "node:fs/promises";
import { LspClient } from "./lsp";
import { contains, fromUri, key, uri, workspaceFor } from "./paths";
import { t, resolveUiLocale } from "./i18n";
import { locate, PendingReveals } from "./navigation";
import { RootPool, largeDocument } from "./pool";
import { randomUUID } from "node:crypto";
import {
  normalizeWorkspaceEdit,
  prepareWorkspaceEdit,
  commitWorkspaceEdit,
  type PreparedFile,
} from "./workspaceEdit";
import { formatWithRuff } from "./ruff";
import { Problems } from "./problems";
import {
  defaults,
  normalizeSettings,
  settingsErrors,
  type Settings,
} from "./settings";
import { filterCodeActions, actionCommand } from "./codeActions";
import { ToolManager } from "./tools";
import { chooseProgramPath } from "./nativeDialogs";
import {
  normalizeKeybindings,
  parseKeybinding,
  keybindingErrors,
  shortcutActions,
  type ShortcutAction,
} from "./keybindings";
import {
  editorActionItems,
  isEditorAction,
  actionUnavailable,
  type ActionState,
  type EditorAction,
  type EditorActionsState,
} from "./editorActions";
let toolManager: ToolManager | undefined;
let programPicker: AbortController | undefined;
let disposeRecording: (() => void) | undefined;
type Binding = {
  path: string;
  root: string;
  workspaceId: string;
  client?: LspClient;
  text: string;
  version: number;
  readOnly?: boolean;
};
const clients = new RootPool<LspClient>();
const bindings = new Map<string, Binding>();
const frameMetrics = new Map<
  string,
  { usedJSHeapSize: number; totalJSHeapSize: number; jsHeapSizeLimit: number }
>();
const pending = new PendingReveals();
const diagnostics = new Map<string, { diagnostics: any[]; version?: number }>();
const problems = new Problems();
let diagnosticTimer: ReturnType<typeof setTimeout> | undefined;
const queuedDiagnostics = new Map<string, any>();
const previews = new Map<
  string,
  {
    token: string;
    root: string;
    files: PreparedFile[];
    expires: number;
    command?: any;
    client?: LspClient;
    source: string;
  }
>();
const actionMenus = new Map<
  string,
  { token: string; text: string; items: any[]; expires: number }
>();
const background = new Map<string, AbortController>();
function cancelBackground(id?: string) {
  for (const [key, controller] of background)
    if (!id || key.startsWith(id + ":")) {
      controller.abort();
      background.delete(key);
    }
}
let previewTimer: ReturnType<typeof setTimeout> | undefined;
let applying = false;
let formatting = false;
let draftCheck:
  { token: string; waiting: Set<string>; resolve: () => void } | undefined;
const skipped = new Set([
  ".git",
  ".orca",
  ".venv",
  "venv",
  "node_modules",
  "__pycache__",
  ".mypy_cache",
  ".pytest_cache",
  "dist",
  "build",
]);
const features = new Set([
  "definition",
  "hover",
  "references",
  "documentSymbol",
  "completion",
  "rename",
  "formatting",
  "signatureHelp",
]);
async function matching(root: string, text: string): Promise<string[]> {
  const found: string[] = [],
    queue = [root];
  let visited = 0;
  const canonical = (s: string) => s.replace(/\r\n/g, "\n");
  const expected = canonical(text),
    bytes = Buffer.byteLength(expected, "utf8");
  let newlines = 0;
  for (let i = 0; i < expected.length; i++)
    if (expected.charCodeAt(i) === 10) newlines++;
  while (queue.length && visited < 18000) {
    const entries = await readdir(queue.shift()!, {
      withFileTypes: true,
    }).catch(() => []);
    for (const ent of entries) {
      if (++visited > 18000) break;
      const file = path.join(ent.parentPath, ent.name);
      if (ent.isDirectory() && !skipped.has(ent.name) && !ent.isSymbolicLink())
        queue.push(file);
      else if (ent.isFile() && /\.(py|pyi|pyw)$/i.test(ent.name)) {
        const size = (await stat(file).catch(() => null))?.size;
        if (size === undefined || size < bytes || size > bytes + newlines)
          continue;
        const data = await readFile(file, "utf8").catch(() => null);
        if (data !== null && canonical(data) === expected) found.push(file);
      }
    }
  }
  return found;
}
export default function activate(orca: OrcaWorkerApi) {
  let settings: Settings = { ...defaults };
  let keybindingWarnings: ShortcutAction[] = [];
  let recording:
    | {
        frame: string;
        panel: string;
        target: ShortcutAction;
        token: string;
        locale: string;
        path?: string;
        started?: (ready: boolean) => void;
        opening?: boolean;
        deliveredFrame?: string;
      }
    | undefined;
  function cancelRecording() {
    if (!recording) return;
    recording.started?.(false);
    orca.panels.post(
      "python.command",
      { action: "cancelRecord", token: recording.token },
      { panel: recording.frame },
    );
    orca.panels.post(
      "python.keyRecording",
      { target: recording.target, state: "cancelled" },
      { panel: recording.panel },
    );
    recording = undefined;
  }
  disposeRecording = cancelRecording;
  function startRecordingIn(frame: string) {
    if (!recording || !editors.has(frame) || recording.deliveredFrame === frame)
      return;
    if (recording.frame !== frame)
      orca.panels.post(
        "python.command",
        { action: "cancelRecord", token: recording.token },
        { panel: recording.frame },
      );
    recording.frame = frame;
    recording.deliveredFrame = frame;
    orca.panels.post(
      "python.command",
      { action: "recordKey", target: recording.target, token: recording.token },
      { panel: frame },
    );
  }
  const editors = new Map<string, ActionState>();
  let activeEditor: string | undefined;
  let editorLocale = "en";
  let lastEditorState = "";
  let cachedSupport:
    { languageService: boolean; formatter: boolean } | undefined;
  function actionSupport() {
    if (cachedSupport) return cachedSupport;
    let languageService = false,
      formatter = false;
    try {
      languageService = !!(settings.pyrightPath || tools.findServer());
    } catch {}
    try {
      formatter = !!(settings.ruffPath || tools.findFormatter());
    } catch {}
    return (cachedSupport = { languageService, formatter });
  }
  function editorState(): EditorActionsState {
    const state = activeEditor && editors.get(activeEditor);
    const support = state ? actionSupport() : {};
    const unavailable: EditorActionsState["unavailable"] = {};
    for (const { id } of editorActionItems) {
      const reason = state
        ? actionUnavailable(id, { ...state, ...support })
        : "openPythonFirst";
      if (reason) unavailable[id] = reason;
    }
    const file = activeEditor ? bindings.get(activeEditor)?.path : undefined;
    return { active: !!state, ...(file ? { path: file } : {}), unavailable };
  }
  function postEditorState() {
    const state = editorState(),
      json = JSON.stringify(state);
    if (json !== lastEditorState) {
      lastEditorState = json;
      orca.panels.post("python.editorActionsState", state);
    }
  }
  function sendEditorCommand(action: EditorAction, locale = editorLocale) {
    locale = resolveUiLocale(settings.uiLanguage, locale);
    if (!activeEditor || !editors.has(activeEditor))
      return t(locale, "openPythonFirst");
    const reason = editorState().unavailable[action];
    if (reason) return t(locale, reason);
    orca.panels.post("python.command", { action }, { panel: activeEditor });
    return t(locale, "commandSent", { action: t(locale, action) });
  }
  for (const { id } of editorActionItems)
    orca.commands.register("python." + id, () => sendEditorCommand(id));
  const tools = new ToolManager((installation) => {
    orca.panels.post("python.installation", installation);
    if (installation.state !== "running")
      void tools
        .status(settings)
        .then((inventory) => {
          cachedSupport = undefined;
          postEditorState();
          orca.panels.post("python.tools", inventory);
          orca.panels.post("python.languageServer", languageServer());
        })
        .catch((error) => orca.log(String(error)));
  });
  toolManager = tools;
  function languageServer() {
    let executable = settings.pyrightPath;
    if (!executable)
      try {
        executable = tools.findServer();
      } catch {}
    const active = clients
      .roots()
      .map((root) => clients.peek(root))
      .find((client) => client && !client.stopped);
    const capability = active?.capabilities;
    return {
      name: /basedpyright/i.test(executable)
        ? "basedpyright"
        : executable
          ? "pyright"
          : "",
      executable,
      ready: !!capability && Object.keys(capability).length > 0,
      semanticHighlighting:
        !!capability?.semanticTokensProvider?.legend &&
        !!(
          capability.semanticTokensProvider.full ||
          capability.semanticTokensProvider.range
        ),
      inlayHints: !!capability?.inlayHintProvider,
      ...(capability ? { codeActions: !!capability.codeActionProvider } : {}),
    };
  }
  function configure(next: Settings, broadcastUnchanged = false) {
    if (JSON.stringify(settings) === JSON.stringify(next)) {
      // Saving recovered defaults still clears the warning in every open frame.
      if (broadcastUnchanged)
        orca.panels.post("python.settings", { settings, keybindingWarnings });
      return;
    }
    const restart =
      next.pyrightPath !== settings.pyrightPath ||
      next.diagnostics !== settings.diagnostics;
    settings = next;
    cachedSupport = undefined;
    cancelBackground();
    actionMenus.clear();
    if (restart) clients.clear();
    clients.configure(settings.maxRoots, settings.idleMinutes * 60_000);
    if (!settings.diagnostics || restart) {
      diagnostics.clear();
      problems.clear();
      queuedDiagnostics.clear();
      for (const b of bindings.values())
        queuedDiagnostics.set(key(b.path), { path: b.path, diagnostics: [] });
      queueProblems();
    }
    orca.panels.post("python.settings", { settings, keybindingWarnings });
    orca.panels.post("python.languageServer", languageServer());
    postEditorState();
  }
  const settingsReady = orca.storage.get("settings").then((value) => {
    keybindingWarnings =
      value && typeof value === "object"
        ? normalizeKeybindings((value as any).keybindings, process.platform)
            .recovered
        : [];
    configure(normalizeSettings(value, process.platform));
  });
  void settingsReady.catch((error) => orca.log(String(error)));
  orca.storage.onDidChange((change) => {
    if (change.key === "settings")
      void orca.storage
        .get("settings")
        .then((value) => {
          keybindingWarnings =
            value && typeof value === "object"
              ? normalizeKeybindings(
                  (value as any).keybindings,
                  process.platform,
                ).recovered
              : [];
          configure(normalizeSettings(value, process.platform));
        })
        .catch((error) => orca.log(String(error)));
  });
  function queueProblems() {
    if (diagnosticTimer) return;
    diagnosticTimer = setTimeout(() => {
      diagnosticTimer = undefined;
      // At most 8 inline posts + one summary per 750 ms (120 posts / 10 s).
      for (const [id, payload] of [...queuedDiagnostics].slice(0, 8)) {
        orca.panels.post("python.diagnostics", payload);
        queuedDiagnostics.delete(id);
      }
      orca.panels.post("python.problems", problems.summary());
      if (queuedDiagnostics.size) queueProblems();
    }, 750);
    diagnosticTimer.unref?.();
  }
  const rows = async () =>
    (await orca.host.call("workspace.list", {})).workspaces;
  async function server(root: string, locale = "en") {
    const entry = clients.acquire(
      key(root),
      () =>
        new LspClient(
          root,
          (method, data) => {
            if (method === "textDocument/publishDiagnostics") {
              if (!settings.diagnostics) return;
              const file = fromUri(data.uri);
              if (
                [...bindings.values()].some(
                  (b) => key(b.path) === key(file) && largeDocument(b.text),
                )
              )
                return;
              const previous = diagnostics.get(key(file));
              if (
                data.version !== undefined &&
                previous?.version !== undefined &&
                data.version < previous.version
              )
                return;
              const bounded: any[] = [];
              let size = 1000;
              for (const d of data.diagnostics.slice(0, 1000)) {
                const item = {
                  ...d,
                  message: String(d.message).slice(0, 2000),
                };
                size += Buffer.byteLength(JSON.stringify(item), "utf8");
                if (size > 180_000) break;
                bounded.push(item);
              }
              diagnostics.delete(key(file));
              diagnostics.set(key(file), {
                diagnostics: bounded,
                version: data.version,
              });
              while (diagnostics.size > 100)
                diagnostics.delete(diagnostics.keys().next().value!);
              while (
                [...diagnostics.values()].reduce(
                  (n, d) => n + d.diagnostics.length,
                  0,
                ) > 2000
              )
                diagnostics.delete(diagnostics.keys().next().value!);
              problems.set(root, file, data.diagnostics, data.version);
              queuedDiagnostics.set(key(file), {
                path: file,
                diagnostics: bounded,
                ...(data.version === undefined
                  ? {}
                  : { version: data.version }),
              });
              while (queuedDiagnostics.size > 100)
                queuedDiagnostics.delete(
                  queuedDiagnostics.keys().next().value!,
                );
              queueProblems();
            } else if (method === "error")
              orca.panels.post("python.status", {
                message: String(data),
                key: "pyrightStopped",
              });
            else if (method === "log") orca.log(String(data));
          },
          settings.pyrightPath || tools.findServer(locale),
          locale,
        ),
    );
    const client = entry.value;
    if (!entry.fresh) return client;
    // A restarted server begins document versions at one; drop its old version clock.
    for (const file of diagnostics.keys())
      if (contains(root, file)) diagnostics.delete(file);
    for (const file of queuedDiagnostics.keys())
      if (contains(root, file)) queuedDiagnostics.delete(file);
    problems.removeRoot(root);
    queueProblems();
    // Replay every open draft into a replacement server, including background editors.
    for (const b of bindings.values()) {
      if (key(b.root) !== key(root)) continue;
      if (largeDocument(b.text)) continue;
      b.client = client;
      b.version = await client.sync(b.path, b.text);
    }
    await client.ready;
    orca.panels.post("python.languageServer", languageServer());
    return client;
  }
  async function dispatch(
    input: Request,
    context: PanelRequestContext,
  ): Promise<Reply> {
    await settingsReady;
    const { action } = input,
      id = context.panel.id;
    const locale = resolveUiLocale(
      settings.uiLanguage,
      typeof input.locale === "string" ? input.locale : "en",
    );
    const text = (name: Parameters<typeof t>[1]) => t(locale, name);
    if (context.panel.surface === "editor") {
      if (action === "close") {
        if (recording?.frame === id && !recording.opening) cancelRecording();
        editors.delete(id);
        if (activeEditor === id) activeEditor = [...editors.keys()].pop();
      } else {
        editors.set(id, {
          connected: !!bindings.get(id),
          readOnly: !!input.readOnly,
          large: false,
          ...input.editorState,
        });
        // Background diagnostics and decoration requests must not steal focus.
        if (!activeEditor || action === "editorFocus" || action === "bind") {
          activeEditor = id;
          editorLocale = locale;
          const current = editors.get(id)!;
          editors.delete(id);
          editors.set(id, current);
        }
      }
      postEditorState();
      if (action === "editorFocus")
        return { ok: true, bound: bindings.has(id) };
      if (action === "close" && !bindings.has(id)) return { ok: true };
    }
    if (action === "editorActionsState") return { editor: editorState() };
    if (action === "recordShortcut") {
      if (!shortcutActions.some((item) => item.id === input.target))
        return { message: text("keyInvalid") };
      if (!activeEditor || !editors.has(activeEditor))
        return { message: text("recordNeedsEditor") };
      cancelRecording();
      const frame = activeEditor;
      const binding = bindings.get(frame);
      const current = (recording = {
        frame,
        panel: id,
        target: input.target,
        token: randomUUID(),
        locale,
        path: binding?.path,
        opening: Boolean(binding),
        started: undefined as ((ready: boolean) => void) | undefined,
      });
      const ready = new Promise<boolean>((resolve) => {
        const timer = setTimeout(() => {
          if (recording === current) cancelRecording();
        }, 5000);
        const abort = () => {
          if (recording === current) cancelRecording();
        };
        current.started = (value) => {
          clearTimeout(timer);
          context.signal.removeEventListener("abort", abort);
          current.started = undefined;
          resolve(value);
        };
        context.signal.addEventListener("abort", abort, { once: true });
        if (context.signal.aborted) abort();
      });
      try {
        // editor.open may create a replacement guest; its bind request below
        // retargets the recorder instead of leaving it in the hidden old frame.
        if (binding) {
          const visible = await orca.host.call("workspace.readContext", {});
          if (visible?.workspaceId !== binding.workspaceId)
            await orca.host.call("workspace.open", {
              workspaceId: binding.workspaceId,
            });
          if (recording !== current)
            return { recording: false, message: text("recordUnavailable") };
          await orca.host.call("editor.open", {
            workspaceId: binding.workspaceId,
            path: path.relative(binding.root, binding.path).replace(/\\/g, "/"),
          });
        }
        if (recording === current) startRecordingIn(current.frame);
      } catch (error) {
        orca.log(String(error));
        if (recording === current) cancelRecording();
      } finally {
        current.opening = false;
      }
      const started = await ready;
      return {
        recording: started,
        message: text(started ? "recordGuide" : "recordUnavailable"),
      };
    }
    if (action === "shortcutRecorderReady") {
      if (
        !recording ||
        context.panel.surface !== "editor" ||
        recording.frame !== id ||
        recording.token !== input.token
      )
        return { ok: false };
      recording.started?.(true);
      orca.panels.post(
        "python.keyRecording",
        { target: recording.target, state: "started" },
        { panel: recording.panel },
      );
      return { ok: true };
    }
    if (action === "recordedShortcut" || action === "cancelShortcutRecording") {
      const current = recording;
      if (
        !current ||
        context.panel.surface !== "editor" ||
        current.frame !== id ||
        current.token !== input.token
      )
        return { ok: false };
      if (action === "cancelShortcutRecording") {
        cancelRecording();
        return { ok: true };
      }
      if (current.started) return { ok: false };
      const parsed = parseKeybinding(input.binding, process.platform);
      const keybindings = {
        ...settings.keybindings,
        [current.target]: parsed?.value || "",
      };
      const issue = keybindingErrors(keybindings, process.platform)[
        current.target
      ];
      if (issue) {
        const message = issue.conflict
          ? t(current.locale, "keyDuplicate", {
              action: t(current.locale, issue.conflict),
            })
          : t(current.locale, "keyInvalid");
        orca.panels.post(
          "python.keyRecording",
          { target: current.target, state: "error", message },
          { panel: current.panel },
        );
        recording = undefined;
        return { error: message };
      }
      const next = { ...settings, keybindings };
      await orca.storage.set("settings", next);
      keybindingWarnings = [];
      configure(next, true);
      orca.panels.post(
        "python.keyRecording",
        {
          target: current.target,
          state: "saved",
          binding: keybindings[current.target],
        },
        { panel: current.panel },
      );
      recording = undefined;
      return { ok: true };
    }
    if (action === "editorCommand")
      return {
        message: isEditorAction(input.command)
          ? sendEditorCommand(input.command, locale)
          : text("failed"),
      };
    if (input.metrics && typeof input.metrics.usedJSHeapSize === "number")
      frameMetrics.set(id, input.metrics);
    if (action === "chooseProgram") {
      if (
        context.panel.surface !== "panel" ||
        !["basedpyright", "ruff"].includes(input.tool)
      )
        return { message: text("pickerUnavailable") };
      if (programPicker) return { message: text("pickerBusy") };
      const controller = new AbortController();
      programPicker = controller;
      const abort = () => controller.abort();
      context.signal.addEventListener("abort", abort, { once: true });
      if (context.signal.aborted) abort();
      try {
        const result = await chooseProgramPath(
          text("chooseProgram"),
          typeof input.initialPath === "string"
            ? input.initialPath.slice(0, 4096)
            : "",
          controller.signal,
        );
        return result.unavailable
          ? { message: text("pickerUnavailable") }
          : result;
      } finally {
        context.signal.removeEventListener("abort", abort);
        if (programPicker === controller) programPicker = undefined;
      }
    }
    if (action === "runtimeInfo") {
      const binding = bindings.get(id);
      return {
        pythonVersion: binding
          ? await tools.pythonVersion(binding.root, context.signal)
          : null,
      };
    }
    if (action === "toolsStatus") {
      cachedSupport = undefined;
      postEditorState();
      return {
        tools: await tools.status(settings),
        installation: tools.state,
        languageServer: languageServer(),
      };
    }
    if (action === "prepareInstall")
      return {
        plan: await tools.prepare(
          input.tool,
          input.update === true,
          id,
          locale,
        ),
      };
    if (action === "installTool")
      return { installation: tools.start(input.token, input.tool, id, locale) };
    if (action === "cancelInstall") {
      tools.cancel(input.id);
      return { installation: tools.state };
    }
    if (action === "settingsGet")
      return { settings, languageServer: languageServer(), keybindingWarnings };
    if (action === "settingsSave" || action === "settingsReset") {
      if (applying) throw new Error(text("loading"));
      const value =
        action === "settingsReset" ? { ...defaults } : input.settings || {};
      const errors = settingsErrors(value, process.platform);
      for (const k of ["pyrightPath", "ruffPath"] as const) {
        if (typeof value[k] !== "string") errors[k] = "settingsPath";
        else if (
          value[k].trim() &&
          !(await stat(value[k].trim()).catch(() => null))?.isFile()
        )
          errors[k] = "settingsPath";
      }
      if (Object.keys(errors).length) return { errors };
      const next = normalizeSettings(
        {
          ...value,
          maxRoots: Number(value.maxRoots),
          idleMinutes: Number(value.idleMinutes),
        },
        process.platform,
      );
      for (const k of ["pyrightPath", "ruffPath"] as const)
        if (next[k]) next[k] = path.resolve(next[k]);
      await orca.storage.set("settings", next);
      keybindingWarnings = [];
      configure(next, true);
      return { settings, languageServer: languageServer() };
    }
    if (action === "problems") return { summary: problems.summary() };
    if (action === "draftSnapshot") {
      const check = draftCheck;
      if (!check || check.token !== input.token || !check.waiting.has(id))
        return { ok: false };
      const binding = bindings.get(id);
      if (binding && typeof input.text === "string") {
        binding.text = input.text;
        binding.readOnly = input.readOnly;
      }
      check.waiting.delete(id);
      if (!check.waiting.size) check.resolve();
      return { ok: true };
    }
    if (action === "renameCancel") {
      previews.delete(id);
      return { ok: true };
    }
    if (action === "typography")
      return { typography: await orca.host.call("editor.readTypography", {}) };
    if (action === "status")
      return {
        pyright: (() => {
          try {
            return settings.pyrightPath || tools.findServer();
          } catch {
            return null;
          }
        })(),
        workspaces: await rows(),
        roots: clients.roots(),
        processes: clients.roots().map((root) => ({
          root,
          pid: clients.peek(root)?.pid,
          capabilities: clients.peek(root)?.capabilities,
        })),
        memory: process.memoryUsage(),
        frames: [...bindings.entries()].map(([id, b]) => ({
          id,
          path: b.path,
          documentBytes: Buffer.byteLength(b.text, "utf8"),
          heap: frameMetrics.get(id) ?? null,
        })),
        memoryPolicy: {
          maxRoots: clients.limit,
          idleMs: clients.idleMs,
          lazy: true,
        },
        bindings: [...bindings.values()].map((b) => ({
          path: b.path,
          version: b.version,
        })),
        pending: pending.snapshot(),
        settings,
        languageServer: languageServer(),
      };
    if (action === "bind") {
      cancelBackground(id);
      actionMenus.delete(id);
      const workspaces = await rows();
      let file: string | undefined;
      const identity = (
        context.panel as typeof context.panel & {
          document?: { workspaceId?: string; path?: string; hostId?: string };
        }
      ).document;
      if (identity?.path && (!identity.hostId || identity.hostId === "local")) {
        const w = workspaces.find((w) => w.id === identity.workspaceId);
        if (w) file = path.resolve(w.path, identity.path);
      }
      if (!file && input.path) {
        if (!path.isAbsolute(input.path))
          return {
            state: "no-file",
            error: text("invalidPath"),
            candidates: [],
          };
        file = path.resolve(input.path);
      }
      if (!file) {
        const current = await orca.host.call("workspace.readContext", {});
        const local = workspaces
          .filter((w) => !w.hostId || w.hostId === "local")
          .sort(
            (a, b) =>
              Number(b.id === current?.workspaceId) -
              Number(a.id === current?.workspaceId),
          );
        const candidates = new Set<string>();
        // Search the focused workspace first; duplicate contents require an explicit choice.
        for (const w of input.text?.trim() ? local : []) {
          for (const f of await matching(w.path, input.text)) candidates.add(f);
          if (w.id === current?.workspaceId && candidates.size) break;
        }
        const location = locate([...candidates]);
        if (location.state !== "resolved")
          return {
            state: location.state,
            candidates: location.candidates,
            error: text(
              location.state === "ambiguous" ? "ambiguous" : "noFile",
            ),
          };
        file = location.path;
      }
      const ws = workspaceFor(workspaces, file);
      if (!ws) throw new Error(text("outsideWorkspace") + file);
      const actual = await realpath(file).catch(() => null);
      if (!actual)
        return { state: "no-file", candidates: [], error: text("noFile") };
      if (!contains(await realpath(ws.path), actual))
        throw new Error(text("symlink"));
      if (!/\.(py|pyi|pyw)$/i.test(actual)) throw new Error(text("pythonOnly"));
      const previous = bindings.get(id);
      if (previous && key(previous.path) !== key(actual))
        previous.client?.close(previous.path);
      const client = clients.peek(key(ws.path));
      // Binding an editor never starts Pyright. The first language action starts it.
      const version =
        client && !client.stopped ? await client.sync(actual, input.text) : 0;
      bindings.set(id, {
        path: actual,
        root: ws.path,
        workspaceId: ws.id,
        client,
        text: input.text,
        version,
        readOnly: input.readOnly,
      });
      if (recording?.path && key(recording.path) === key(actual))
        startRecordingIn(id);
      if (editors.has(id)) {
        editors.set(id, { ...editors.get(id)!, connected: true });
        postEditorState();
      }
      return {
        actionSupport: actionSupport(),
        keybindingWarnings,
        path: actual,
        workspaceId: ws.id,
        capabilities: client?.capabilities || {},
        version,
        diagnostics: diagnostics.get(key(actual))?.diagnostics || [],
        state: "resolved",
        reveal: pending.get(actual),
        settings,
      };
    }
    if (action === "open") {
      const file = fromUri(input.uri),
        ws = workspaceFor(await rows(), file);
      if (!ws) throw new Error(text("outsideWorkspace") + file);
      const jump = pending.set(file, input.position as Position),
        token = jump.token;
      try {
        await orca.host.call("workspace.open", { workspaceId: ws.id });
        await orca.host.call("editor.open", {
          workspaceId: ws.id,
          path: path.relative(ws.path, file).replace(/\\/g, "/"),
        });
        orca.panels.post("python.reveal", {
          path: file,
          position: jump.position,
          token,
        });
        return { path: file, opened: true };
      } catch (e) {
        pending.ack(file, token);
        throw e;
      }
    }
    const b = bindings.get(id);
    if (!b) throw new Error(text("notConnected"));
    if (action === "reveal") return { reveal: pending.get(b.path) };
    if (action === "revealAck") {
      pending.ack(b.path, input.token);
      return { ok: true };
    }
    if (action === "close") {
      cancelBackground(id);
      actionMenus.delete(id);
      previews.delete(id);
      bindings.delete(id);
      frameMetrics.delete(id);
      if (
        ![...bindings.values()].some((other) => key(other.path) === key(b.path))
      )
        b.client?.close(b.path);
      return { ok: true };
    }
    if (action === "sync") {
      if (b.text !== input.text) {
        cancelBackground(id);
        actionMenus.delete(id);
      }
      b.text = input.text;
      if (
        b.client &&
        !b.client.stopped &&
        clients.peek(key(b.root)) === b.client
      )
        if (largeDocument(b.text)) b.client.close(b.path);
        else b.version = await b.client.sync(b.path, b.text);
      return { version: b.version };
    }
    if (action === "format") {
      if (b.readOnly) throw new Error(text("readOnly"));
      if (largeDocument(input.text)) throw new Error(text("largeFile"));
      if (formatting) throw new Error(text("loading"));
      formatting = true;
      try {
        return {
          text: await formatWithRuff(b.path, input.text, locale, {
            executable: settings.ruffPath || tools.findFormatter(locale),
          }),
        };
      } finally {
        formatting = false;
      }
    }
    if (action === "completionResolve") {
      if (!settings.completion) return { result: input.item };
      if (largeDocument(b.text)) throw new Error(text("largeFile"));
      b.client = await server(b.root, locale);
      if (!b.client.capabilities.completionProvider?.resolveProvider)
        return { result: input.item };
      return {
        result: await b.client.request("completionItem/resolve", input.item),
      };
    }
    if (action === "decorations" || action === "codeActions") {
      const kind = action === "codeActions" ? "codeAction" : input.kind;
      if (!["semantic", "inlay", "codeAction"].includes(kind))
        throw new Error("Unsupported decoration request");
      if (typeof input.text === "string") b.text = input.text;
      if (largeDocument(b.text)) return { result: null, limited: true };
      if (
        (kind === "semantic" && !settings.semanticHighlighting) ||
        (kind === "inlay" && !settings.inlayHints)
      )
        return { result: null, disabled: true };
      const requestKey = id + ":" + kind;
      background.get(requestKey)?.abort();
      background.delete(requestKey);
      if (background.size >= 6) return { result: null, busy: true };
      const controller = new AbortController();
      background.set(requestKey, controller);
      const signal = AbortSignal.any([controller.signal, context.signal]);
      const source = b.text;
      try {
        b.client = await server(b.root, locale);
        if (signal.aborted || source !== b.text)
          return { result: null, stale: true };
        b.version = await b.client.sync(b.path, source);
        if (signal.aborted) return { result: null, stale: true };
        const capabilities = b.client.capabilities;
        const provider = capabilities.semanticTokensProvider;
        let method: string,
          params: any = { textDocument: { uri: uri(b.path) } };
        if (kind === "semantic") {
          if (!provider?.legend || (!provider.full && !provider.range))
            return {
              result: null,
              unsupported: text("noSemantic"),
              capabilities,
            };
          method =
            "textDocument/semanticTokens/" + (provider.full ? "full" : "range");
          if (!provider.full) params.range = input.range;
        } else if (kind === "inlay") {
          if (!capabilities.inlayHintProvider)
            return { result: null, unsupported: text("noInlay"), capabilities };
          method = "textDocument/inlayHint";
          params.range = input.range;
        } else {
          if (!capabilities.codeActionProvider)
            return { items: [], unsupported: text("noActions") };
          method = "textDocument/codeAction";
          params.range = input.range;
          params.context = {
            diagnostics:
              diagnostics
                .get(key(b.path))
                ?.diagnostics.filter((d) => {
                  const cmp = (a: Position, c: Position) =>
                    a.line - c.line || a.character - c.character;
                  return (
                    d.range &&
                    cmp(d.range.start, input.range.end) <= 0 &&
                    cmp(d.range.end, input.range.start) >= 0
                  );
                })
                .slice(0, 200) || [],
            triggerKind: 1,
          };
        }
        const result = await b.client.request(method, params, signal);
        if (source !== b.text || signal.aborted)
          return { result: null, stale: true };
        if (kind === "codeAction") {
          if (JSON.stringify(result)?.length > 500_000)
            return { items: [], limited: true };
          const items = filterCodeActions(result),
            token = randomUUID();
          actionMenus.set(id, {
            token,
            text: source,
            items,
            expires: Date.now() + 60_000,
          });
          while (actionMenus.size > 8)
            actionMenus.delete(actionMenus.keys().next().value!);
          return {
            token,
            items: items.map((a, index) => ({
              index,
              title: a.title,
              kind: a.kind || "",
            })),
          };
        }
        // Bound IPC output as well as renderer allocation.
        if (
          kind === "semantic" &&
          (!Array.isArray(result?.data) || result.data.length > 250_000)
        )
          return { result: null };
        if (JSON.stringify(result)?.length > 500_000)
          return { result: null, limited: true };
        return {
          result:
            kind === "inlay" && Array.isArray(result)
              ? result.slice(0, 2000)
              : result,
          legend: provider?.legend,
          version: b.version,
        };
      } finally {
        if (background.get(requestKey) === controller)
          background.delete(requestKey);
      }
    }
    if (action === "renamePreview" || action === "codeActionPreview") {
      if (applying) throw new Error(text("loading"));
      previews.clear(); // One bounded transaction globally, expires after one minute.
      if (b.readOnly) throw new Error(text("readOnly"));
      if (largeDocument(input.text)) throw new Error(text("largeFile"));
      if (action === "renamePreview" && !/^[A-Za-z_]\w*$/.test(input.newName))
        throw new Error(text("invalidName"));
      b.text = input.text;
      b.client = await server(b.root, locale);
      b.version = await b.client.sync(b.path, b.text);
      let edit: any, command: any;
      if (action === "renamePreview") {
        // Resolve imports before a cold rename builds the cross-file reference graph.
        await b.client.request("textDocument/hover", {
          textDocument: { uri: uri(b.path) },
          position: input.position,
        });
        edit = await b.client.request("textDocument/rename", {
          textDocument: { uri: uri(b.path) },
          position: input.position,
          newName: input.newName,
        });
      } else {
        const menu = actionMenus.get(id);
        if (
          !menu ||
          menu.token !== input.token ||
          menu.text !== input.text ||
          menu.expires < Date.now()
        )
          throw new Error(text("actionChanged"));
        let item = menu.items[input.index];
        if (!item) throw new Error(text("actionChanged"));
        if (
          !item.edit &&
          typeof item.command !== "string" &&
          b.client.capabilities.codeActionProvider?.resolveProvider
        )
          item = await b.client.request(
            "codeAction/resolve",
            item,
            context.signal,
          );
        command = actionCommand(item);
        if (
          command &&
          !b.client.capabilities.executeCommandProvider?.commands?.includes(
            command.command,
          )
        )
          throw new Error(text("unsupportedCommand") + command.command);
        edit = item.edit;
        if (!edit && !command) throw new Error(text("noActions"));
      }
      const files = await prepareWorkspaceEdit(
        b.root,
        normalizeWorkspaceEdit(edit, locale),
        bindings.values(),
        locale,
      );
      const token = randomUUID();
      previews.set(id, {
        token,
        root: b.root,
        files,
        expires: Date.now() + 60_000,
        command,
        client: b.client,
        source: input.text,
      });
      clearTimeout(previewTimer);
      previewTimer = setTimeout(() => previews.clear(), 60_000);
      previewTimer.unref?.();
      return {
        token,
        command: command?.command,
        files: files.map((f) => {
          const lines = new Set<number>();
          for (const e of f.edits)
            for (
              let line = e.range.start.line;
              line <= e.range.end.line;
              line++
            )
              lines.add(line);
          return { path: f.path, edits: f.edits.length, lines: lines.size };
        }),
      };
    }
    if (action === "renameApply" || action === "codeActionApply") {
      const preview = previews.get(id);
      if (
        !preview ||
        preview.token !== input.token ||
        preview.expires < Date.now()
      )
        throw new Error(text("changed"));
      if (applying) throw new Error(text("loading"));
      if (b.readOnly) throw new Error(text("readOnly"));
      if (preview.source !== input.text) throw new Error(text("actionChanged"));
      applying = true;
      const token = randomUUID();
      let timer: ReturnType<typeof setTimeout> | undefined;
      try {
        b.text = input.text;
        const paths = new Set(preview.files.map((f) => key(f.path)));
        const waiting = new Set(
          [...bindings]
            .filter(([, item]) => paths.has(key(item.path)))
            .map(([id]) => id),
        );
        await new Promise<void>((resolve, reject) => {
          draftCheck = { token, waiting, resolve };
          timer = setTimeout(
            () => reject(new Error(text("draftUnavailable"))),
            3000,
          );
          orca.panels.post("python.draftCheck", {
            token,
            paths: preview.files.map((f) => f.path),
          });
          if (!waiting.size) resolve();
        });
        clearTimeout(timer);
        if (context.signal.aborted) throw new Error(text("changed"));
        await commitWorkspaceEdit(
          preview.root,
          preview.files,
          () => bindings.values(),
          locale,
        );
        for (const f of preview.files)
          for (const binding of bindings.values())
            if (key(binding.path) === key(f.path)) {
              binding.text = f.after.toString("utf8");
              if (binding.client && !binding.client.stopped)
                binding.version = await binding.client
                  .sync(binding.path, binding.text)
                  .catch(() => binding.version);
            }
        const changedClient = clients.peek(key(preview.root));
        try {
          changedClient?.filesChanged(preview.files.map((f) => f.path));
        } catch (error) {
          orca.log(String(error));
        }
        previews.delete(id);
        if (preview.command) {
          if (!preview.client || preview.client.stopped)
            throw new Error(text("pyrightStopped"));
          try {
            await preview.client.request(
              "workspace/executeCommand",
              preview.command,
              context.signal,
            );
          } catch (error) {
            throw new Error(
              (preview.files.length
                ? text("editAppliedCommandFailed")
                : text("unsupportedCommand")) + String(error),
            );
          }
        }
        return { ok: true };
      } finally {
        clearTimeout(timer);
        draftCheck = undefined;
        applying = false;
        orca.panels.post("python.draftRelease", { token });
      }
    }
    if (action === "diagnostics") {
      if (!settings.diagnostics) return { diagnostics: [], disabled: true };
      b.text = input.text ?? b.text;
      if (largeDocument(b.text)) return { diagnostics: [], limited: true };
      b.client = await server(b.root, locale);
      b.version = await b.client.sync(b.path, b.text);
      return {
        diagnostics: diagnostics.get(key(b.path))?.diagnostics || [],
        version: b.version,
      };
    }
    if (action === "feature") {
      if (input.method === "completion" && !settings.completion)
        return { result: [] };
      if (!features.has(input.method))
        throw new Error("Unsupported LSP method");
      if (typeof input.text === "string") b.text = input.text;
      if (largeDocument(b.text) && input.method !== "definition")
        return { unsupported: text("largeFile") };
      b.client = await server(b.root, locale);
      b.version = await b.client.sync(b.path, b.text);
      if (
        input.method === "formatting" &&
        !b.client.capabilities.documentFormattingProvider
      )
        return {
          unsupported: text("noFormat"),
        };
      return {
        result: await b.client.request("textDocument/" + input.method, {
          ...(input.params || {}),
          textDocument: { uri: uri(b.path) },
        }),
        version: b.version,
      };
    }
    throw new Error("Unknown Python Editor request: " + action);
  }
  orca.panels.handle("python.request", dispatch);
  orca.events.on("editor.typography.changed", (typography) => {
    orca.panels.post("python.typography", typography);
  });
}
export function deactivate() {
  disposeRecording?.();
  disposeRecording = undefined;
  programPicker?.abort();
  programPicker = undefined;
  toolManager?.dispose();
  toolManager = undefined;
  cancelBackground();
  actionMenus.clear();
  clearTimeout(previewTimer);
  clearTimeout(diagnosticTimer);
  diagnosticTimer = undefined;
  queuedDiagnostics.clear();
  previews.clear();
  problems.clear();
  clients.clear();
  bindings.clear();
  frameMetrics.clear();
  pending.clear();
  diagnostics.clear();
}
