import {
  spawn,
  spawnSync,
  type ChildProcessWithoutNullStreams,
} from "node:child_process";
import path from "node:path";
import { uri } from "./paths";
import { findPyright, spawnCommand } from "./launch";
import { t } from "./i18n";
export { findPyright } from "./launch";

export class LspClient {
  private child!: ChildProcessWithoutNullStreams;
  private buffer = Buffer.alloc(0);
  private next = 0;
  private pending = new Map<
    number,
    {
      resolve(v: any): void;
      reject(e: Error): void;
      timer: ReturnType<typeof setTimeout>;
      cleanup?: () => void;
    }
  >();
  private documents = new Map<string, { text: string; version: number }>();
  capabilities: Record<string, any> = {};
  ready: Promise<void>;
  stopped = false;
  private disposing = false;
  get pid() {
    return this.child.pid;
  }
  constructor(
    readonly root: string,
    private notify: (method: string, data: any) => void,
    executable = findPyright(),
    private locale = "en",
  ) {
    const launch = spawnCommand(executable);
    this.child = spawn(launch.command, launch.args, {
      cwd: root,
      shell: launch.shell,
      windowsHide: true,
      stdio: "pipe",
    });
    this.child.stdout.on("data", (chunk: Buffer) => this.receive(chunk));
    this.child.stderr.on("data", (chunk: Buffer) =>
      this.notify("log", chunk.toString()),
    );
    this.child.on("error", (e) =>
      this.fail(new Error(t(this.locale, "pyrightStart") + e.message)),
    );
    this.child.on("exit", (code) =>
      this.fail(new Error(t(this.locale, "pyrightExit") + code)),
    );
    this.child.stdin.on("error", (e) => this.fail(e));
    this.ready = this.initialize();
    void this.ready.catch(() => {});
  }
  private async initialize() {
    const result = await this.request("initialize", {
      processId: process.pid,
      rootUri: uri(this.root),
      workspaceFolders: [
        { uri: uri(this.root), name: path.basename(this.root) },
      ],
      capabilities: {
        workspace: { configuration: true, workspaceFolders: true },
        textDocument: {
          semanticTokens: {
            requests: { range: true, full: true },
            tokenTypes: [
              "namespace",
              "type",
              "class",
              "enum",
              "interface",
              "struct",
              "typeParameter",
              "parameter",
              "variable",
              "property",
              "enumMember",
              "event",
              "function",
              "method",
              "macro",
              "keyword",
              "modifier",
              "comment",
              "string",
              "number",
              "regexp",
              "operator",
              "decorator",
            ],
            tokenModifiers: [
              "declaration",
              "definition",
              "readonly",
              "static",
              "deprecated",
              "abstract",
              "async",
              "modification",
              "documentation",
              "defaultLibrary",
            ],
            formats: ["relative"],
            overlappingTokenSupport: false,
            multilineTokenSupport: false,
          },
          inlayHint: { resolveSupport: { properties: [] } },
          codeAction: {
            codeActionLiteralSupport: {
              codeActionKind: {
                valueSet: ["quickfix", "refactor", "source.organizeImports"],
              },
            },
            dataSupport: true,
            resolveSupport: { properties: ["edit", "command"] },
            disabledSupport: true,
          },
          synchronization: { didSave: true },
          hover: { contentFormat: ["markdown", "plaintext"] },
          completion: {
            completionItem: {
              snippetSupport: true,
              resolveSupport: {
                properties: ["additionalTextEdits", "documentation", "detail"],
              },
            },
          },
          signatureHelp: {
            signatureInformation: {
              documentationFormat: ["plaintext"],
              parameterInformation: { labelOffsetSupport: true },
            },
            contextSupport: true,
          },
          definition: { linkSupport: true },
          documentSymbol: { hierarchicalDocumentSymbolSupport: true },
          publishDiagnostics: { versionSupport: true },
        },
        general: { positionEncodings: ["utf-16"] },
      },
    });
    this.capabilities = result.capabilities || {};
    this.send("initialized", {});
    this.send("workspace/didChangeConfiguration", {
      settings: {
        python: {
          analysis: {
            autoSearchPaths: true,
            diagnosticMode: "openFilesOnly",
            typeCheckingMode: "basic",
            useLibraryCodeForTypes: true,
          },
        },
      },
    });
  }
  private write(message: any) {
    if (this.stopped) throw new Error(t(this.locale, "pyrightStopped"));
    const data = JSON.stringify(message);
    this.child.stdin.write(
      "Content-Length: " + Buffer.byteLength(data) + "\r\n\r\n" + data,
    );
  }
  send(method: string, params: any) {
    this.write({ jsonrpc: "2.0", method, params });
  }
  request(method: string, params: any, signal?: AbortSignal): Promise<any> {
    if (signal?.aborted) return Promise.reject(new Error("Request cancelled"));
    const id = ++this.next;
    return new Promise((resolve, reject) => {
      const cancel = (message: string) => {
        const entry = this.pending.get(id);
        if (!entry) return;
        clearTimeout(entry.timer);
        entry.cleanup?.();
        this.pending.delete(id);
        try {
          this.send("$/cancelRequest", { id });
        } catch {}
        reject(new Error(message));
      };
      const abort = () => cancel("Request cancelled");
      const timer = setTimeout(
        () => cancel(t(this.locale, "timeout") + method),
        25000,
      );
      const cleanup = () => signal?.removeEventListener("abort", abort);
      this.pending.set(id, { resolve, reject, timer, cleanup });
      signal?.addEventListener("abort", abort, { once: true });
      try {
        this.write({ jsonrpc: "2.0", id, method, params });
      } catch (e) {
        clearTimeout(timer);
        cleanup();
        this.pending.delete(id);
        reject(e);
      }
    });
  }
  private receive(chunk: Buffer) {
    this.buffer = Buffer.concat([this.buffer, chunk]);
    for (;;) {
      const end = this.buffer.indexOf("\r\n\r\n");
      if (end < 0) return;
      const length = /Content-Length:\s*(\d+)/i.exec(
        this.buffer.subarray(0, end).toString(),
      );
      if (!length) {
        this.fail(new Error("Invalid LSP header"));
        return;
      }
      const size = Number(length[1]);
      if (this.buffer.length < end + 4 + size) return;
      const data = this.buffer.subarray(end + 4, end + 4 + size);
      this.buffer = this.buffer.subarray(end + 4 + size);
      try {
        this.message(JSON.parse(data.toString("utf8")));
      } catch (e) {
        this.notify("log", String(e));
      }
    }
  }
  private message(msg: any) {
    if (msg.method && msg.id !== undefined) {
      let result: any = null;
      if (msg.method === "workspace/configuration")
        result = (msg.params.items || []).map((item: any) =>
          item.section === "python"
            ? {
                analysis: {
                  autoSearchPaths: true,
                  typeCheckingMode: "basic",
                  diagnosticMode: "openFilesOnly",
                },
              }
            : item.section === "python.analysis"
              ? {
                  autoSearchPaths: true,
                  typeCheckingMode: "basic",
                  diagnosticMode: "openFilesOnly",
                }
              : {},
        );
      else if (msg.method === "workspace/workspaceFolders")
        result = [{ uri: uri(this.root), name: path.basename(this.root) }];
      else if (
        ![
          "client/registerCapability",
          "window/workDoneProgress/create",
          "client/unregisterCapability",
        ].includes(msg.method)
      ) {
        this.write({
          jsonrpc: "2.0",
          id: msg.id,
          error: { code: -32601, message: "Unsupported client request" },
        });
        return;
      }
      this.write({ jsonrpc: "2.0", id: msg.id, result });
      return;
    }
    if (msg.method) {
      this.notify(msg.method, msg.params);
      return;
    }
    const entry = this.pending.get(msg.id);
    if (entry) {
      clearTimeout(entry.timer);
      entry.cleanup?.();
      this.pending.delete(msg.id);
      msg.error
        ? entry.reject(new Error(msg.error.message))
        : entry.resolve(msg.result);
    }
  }
  async sync(file: string, text: string) {
    text = text.replace(/^\uFEFF/, "");
    await this.ready;
    if (this.stopped) throw new Error(t(this.locale, "pyrightStopped"));
    const id = uri(file),
      old = this.documents.get(id);
    if (old?.text === text) return old.version;
    const version = (old?.version || 0) + 1;
    this.documents.set(id, { text, version });
    this.send(
      old ? "textDocument/didChange" : "textDocument/didOpen",
      old
        ? { textDocument: { uri: id, version }, contentChanges: [{ text }] }
        : { textDocument: { uri: id, languageId: "python", version, text } },
    );
    return version;
  }
  close(file: string) {
    const id = uri(file);
    if (this.documents.delete(id) && !this.stopped)
      this.send("textDocument/didClose", { textDocument: { uri: id } });
  }
  filesChanged(files: string[]) {
    if (!this.stopped)
      this.send("workspace/didChangeWatchedFiles", {
        changes: files.map((file) => ({ uri: uri(file), type: 2 })),
      });
  }
  private fail(error: Error) {
    this.stopped = true;
    for (const p of this.pending.values()) {
      clearTimeout(p.timer);
      p.cleanup?.();
      p.reject(error);
    }
    this.pending.clear();
    if (!this.disposing) this.notify("error", error.message);
  }
  dispose() {
    this.disposing = true;
    if (!this.stopped) {
      try {
        this.send("exit", {});
      } catch {}
    }
    this.stopped = true;
    if (process.platform === "win32" && this.child.pid) {
      spawnSync("taskkill", ["/pid", String(this.child.pid), "/T", "/F"], {
        windowsHide: true,
        shell: false,
        timeout: 3000,
        stdio: "ignore",
      });
    } else this.child.kill();
    this.documents.clear();
    this.buffer = Buffer.alloc(0);
    this.fail(new Error("Pyright stopped"));
  }
}
