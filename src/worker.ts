import type { OrcaWorkerApi, PanelRequestContext } from "orca/worker";
import type { Request, Reply, Position } from "./protocol";
import path from "node:path";
import { readdir, readFile, realpath, stat } from "node:fs/promises";
import { LspClient, findPyright } from "./lsp";
import { contains, fromUri, key, uri, workspaceFor } from "./paths";
import { t } from "./i18n";
import { locate, PendingReveals } from "./navigation";
import { RootPool, largeDocument } from "./pool";
type Binding = {
  path: string;
  root: string;
  workspaceId: string;
  client?: LspClient;
  text: string;
  version: number;
};
const clients = new RootPool<LspClient>();
const bindings = new Map<string, Binding>();
const frameMetrics = new Map<
  string,
  { usedJSHeapSize: number; totalJSHeapSize: number; jsHeapSizeLimit: number }
>();
const pending = new PendingReveals();
const diagnostics = new Map<string, { diagnostics: any[]; version?: number }>();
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
                ![...bindings.values()].some(
                  (b) => key(b.path) === key(file) && !largeDocument(b.text),
                )
              )
                return;
              diagnostics.set(key(file), data);
              orca.panels.post("python.diagnostics", {
                path: file,
                diagnostics: data.diagnostics,
                ...(data.version === undefined
                  ? {}
                  : { version: data.version }),
              });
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
      bindings.delete(id);
      frameMetrics.delete(id);
      if (
        ![...bindings.values()].some((other) => key(other.path) === key(b.path))
      )
        b.client?.close(b.path);
      diagnostics.delete(key(b.path));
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
  clients.clear();
  bindings.clear();
  frameMetrics.clear();
  pending.clear();
  diagnostics.clear();
}
