import type { OrcaWorkerApi, PanelRequestContext } from "orca/worker";
import type { Request, Reply, Position } from "./protocol";
import path from "node:path";
import { readdir, readFile, realpath, stat } from "node:fs/promises";
import { LspClient, findPyright } from "./lsp";
import { contains, fromUri, key, uri, workspaceFor } from "./paths";
import { t } from "./i18n";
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
  { token: string; root: string; files: PreparedFile[]; expires: number }
>();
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
          findPyright({ locale }),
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
      b.client = client;
      b.version = await client.sync(b.path, b.text);
    }
    return client;
  }
  async function dispatch(
    input: Request,
    context: PanelRequestContext,
  ): Promise<Reply> {
    const { action } = input,
      id = context.panel.id;
    const locale = typeof input.locale === "string" ? input.locale : "en";
    if (input.metrics && typeof input.metrics.usedJSHeapSize === "number")
      frameMetrics.set(id, input.metrics);
    const text = (name: Parameters<typeof t>[1]) => t(locale, name);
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
            return findPyright();
          } catch {
            return null;
          }
        })(),
        workspaces: await rows(),
        roots: clients.roots(),
        processes: clients
          .roots()
          .map((root) => ({ root, pid: clients.peek(root)?.pid })),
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
      };
    if (action === "bind") {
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
      return {
        path: actual,
        workspaceId: ws.id,
        capabilities: client?.capabilities || {},
        version,
        diagnostics: diagnostics.get(key(actual))?.diagnostics || [],
        state: "resolved",
        reveal: pending.get(actual),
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
      b.text = input.text;
      if (
        b.client &&
        !b.client.stopped &&
        clients.peek(key(b.root)) === b.client
      )
        b.version = await b.client.sync(b.path, b.text);
      return { version: b.version };
    }
    if (action === "format") {
      if (b.readOnly) throw new Error(text("readOnly"));
      if (largeDocument(input.text)) throw new Error(text("largeFile"));
      if (formatting) throw new Error(text("loading"));
      formatting = true;
      try {
        return { text: await formatWithRuff(b.path, input.text, locale) };
      } finally {
        formatting = false;
      }
    }
    if (action === "completionResolve") {
      if (largeDocument(b.text)) throw new Error(text("largeFile"));
      b.client = await server(b.root, locale);
      if (!b.client.capabilities.completionProvider?.resolveProvider)
        return { result: input.item };
      return {
        result: await b.client.request("completionItem/resolve", input.item),
      };
    }
    if (action === "renamePreview") {
      if (applying) throw new Error(text("loading"));
      previews.clear(); // One bounded transaction globally, expires after one minute.
      if (b.readOnly) throw new Error(text("readOnly"));
      if (largeDocument(input.text)) throw new Error(text("largeFile"));
      if (!/^[A-Za-z_]\w*$/.test(input.newName))
        throw new Error(text("invalidName"));
      b.text = input.text;
      b.client = await server(b.root, locale);
      b.version = await b.client.sync(b.path, b.text);
      // Resolve imports before a cold rename builds the cross-file reference graph.
      await b.client.request("textDocument/hover", {
        textDocument: { uri: uri(b.path) },
        position: input.position,
      });
      const edit = await b.client.request("textDocument/rename", {
        textDocument: { uri: uri(b.path) },
        position: input.position,
        newName: input.newName,
      });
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
      });
      clearTimeout(previewTimer);
      previewTimer = setTimeout(() => previews.clear(), 60_000);
      previewTimer.unref?.();
      return {
        token,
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
    if (action === "renameApply") {
      const preview = previews.get(id);
      if (
        !preview ||
        preview.token !== input.token ||
        preview.expires < Date.now()
      )
        throw new Error(text("changed"));
      if (applying) throw new Error(text("loading"));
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
        return { ok: true };
      } finally {
        clearTimeout(timer);
        draftCheck = undefined;
        applying = false;
        orca.panels.post("python.draftRelease", { token });
      }
    }
    if (action === "diagnostics") {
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
