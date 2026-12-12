import { basicSetup } from "codemirror";
import { EditorState, Compartment } from "@codemirror/state";
import { EditorView, keymap, hoverTooltip } from "@codemirror/view";
import { python } from "@codemirror/lang-python";
import {
  autocompletion,
  type CompletionContext,
} from "@codemirror/autocomplete";
import { setDiagnostics } from "@codemirror/lint";
import { indentWithTab } from "@codemirror/commands";
import type { Position, Location, Request } from "../src/protocol";
import type { Typography } from "../src/typography";
import { start } from "./sync";
import { isChinese } from "../src/i18n";
import { largeDocument } from "../src/limits";
import { theme, typography, colors, fontExtensions } from "./appearance";
import {
  el,
  tr,
  status,
  run,
  list,
  row,
  note,
  state,
  loadPanel,
  paged,
  form,
  toolbar,
  panelIs,
} from "./ui";

const samePath = (a: string, b: string) => {
  const normalize = (s: string) => {
    const normalized = s.replace(/\\/g, "/");
    return /^[A-Za-z]:/.test(normalized) || normalized.startsWith("//")
      ? normalized.toLowerCase()
      : normalized;
  };
  return normalize(a) === normalize(b);
};
const call = (input: Request) => {
  const memory = (
    performance as Performance & {
      memory?: {
        usedJSHeapSize: number;
        totalJSHeapSize: number;
        jsHeapSizeLimit: number;
      };
    }
  ).memory;
  return orca.plugin.request(
    "python.request",
    JSON.parse(
      JSON.stringify({
        ...input,
        locale: orca.locale,
        metrics: memory
          ? {
              usedJSHeapSize: memory.usedJSHeapSize,
              totalJSHeapSize: memory.totalJSHeapSize,
              jsHeapSizeLimit: memory.jsHeapSizeLimit,
            }
          : undefined,
      }),
    ),
    { timeoutMs: 120000 },
  );
};
let file = "",
  version = 0,
  replacing = false,
  revision = 0,
  revealToken = "";
let syncTimer: ReturnType<typeof setTimeout>;
let diagnosticRows: any[] = [];
let large = false;
const language = new Compartment();
const session = await start();
const isLarge = () =>
  large || view.state.doc.length > 1_000_000 || view.state.doc.lines > 5000;
const at = (pos: number): Position => {
  const l = view.state.doc.lineAt(pos);
  return { line: l.number - 1, character: pos - l.from };
};
const offset = (p: Position) => {
  const l = view.state.doc.line(
    Math.min(view.state.doc.lines, Math.max(1, p.line + 1)),
  );
  return l.from + Math.min(l.length, Math.max(0, p.character));
};
function reveal(p: Position) {
  const pos = offset(p);
  view.dispatch({
    selection: { anchor: pos },
    effects: EditorView.scrollIntoView(pos, { y: "center" }),
  });
  const cursor = tr("cursor", { line: p.line + 1, column: p.character + 1 });
  view.contentDOM.setAttribute(
    "aria-label",
    tr("editor") + " " + file + " " + cursor,
  );
  status("Pyright · " + cursor);
  view.focus();
}
async function consumeReveal(jump: any) {
  if (!jump || jump.token === revealToken) return;
  reveal(jump.position);
  await call({ action: "revealAck", token: jump.token });
  revealToken = jump.token;
}
async function feature(method: string, params: Record<string, any> = {}) {
  if (!file) throw new Error(tr("notConnected"));
  if (isLarge() && method !== "definition") throw new Error(tr("largeFile"));
  const reply = await call({
    action: "feature",
    method,
    params,
    text: view.state.doc.toString(),
  });
  if (reply.unsupported) throw new Error(reply.unsupported);
  version = reply.version;
  return reply.result;
}
const hover = hoverTooltip(async (_v, pos) => {
  if (!file || isLarge()) return null;
  const rev = revision,
    word = view.state.wordAt(pos);
  const result = await feature("hover", { position: at(pos) }).catch((e) => {
    status(e.message, true);
    return null;
  });
  if (!result || rev !== revision) return null;
  const contents = Array.isArray(result.contents)
    ? result.contents
    : [result.contents];
  const text = contents
    .map((c: any) => (typeof c === "string" ? c : c?.value || ""))
    .join("\n\n");
  if (!text) return null;
  return {
    pos: result.range ? offset(result.range.start) : word?.from || pos,
    end: result.range ? offset(result.range.end) : word?.to,
    create() {
      const dom = document.createElement("div");
      dom.className = "py-hover";
      dom.textContent = text;
      return { dom };
    },
  };
});
async function complete(ctx: CompletionContext) {
  if (!file || isLarge()) return null;
  const word = ctx.matchBefore(/[\w]+/);
  if (
    !ctx.explicit &&
    !word &&
    view.state.doc.sliceString(ctx.pos - 1, ctx.pos) !== "."
  )
    return null;
  const result = await feature("completion", {
    position: at(ctx.pos),
    context: { triggerKind: 1 },
  }).catch(() => null);
  if (ctx.aborted || !result) return null;
  const items = Array.isArray(result) ? result : result.items || [];
  return {
    from: word?.from ?? ctx.pos,
    options: items.slice(0, 500).map((i: any) => ({
      label: i.label,
      detail: i.detail,
      type: [2, 3].includes(i.kind)
        ? "function"
        : [7, 8, 22].includes(i.kind)
          ? "class"
          : i.kind === 6
            ? "variable"
            : "property",
      apply: i.insertText || i.label,
      info:
        typeof i.documentation === "string"
          ? i.documentation
          : i.documentation?.value,
    })),
    validFor: /\w*/,
  };
}
const view = new EditorView({
  parent: el("editor"),
  state: EditorState.create({
    doc: session.value,
    extensions: [
      basicSetup,
      language.of(largeDocument(session.value) ? [] : python()),
      hover,
      EditorState.phrases.of(
        isChinese(orca.locale)
          ? {
              Find: "查找",
              Replace: "替换",
              next: "下一个",
              previous: "上一个",
              all: "全部",
              "match case": "区分大小写",
              "by word": "全字匹配",
              regexp: "正则表达式",
              close: "关闭",
              replace: "替换",
              "replace all": "全部替换",
              "Find next": "查找下一个",
              "Find previous": "查找上一个",
              "No diagnostics": "没有问题",
              Diagnostics: "问题",
              "Fold line": "折叠行",
              "Unfold line": "展开行",
              to: "至",
              "folded code": "已折叠代码",
              "Control character": "控制字符",
            }
          : {},
      ),
      autocompletion({ override: [complete] }),
      theme.of(colors(document.documentElement.classList.contains("dark"))),
      typography.of([]),
      EditorState.readOnly.of(session.readOnly),
      EditorView.editable.of(!session.readOnly),
      keymap.of([
        {
          key: "F12",
          run: () => {
            run(() => definitions());
            return true;
          },
        },
        {
          key: "Shift-F12",
          run: () => {
            run(references);
            return true;
          },
        },
        {
          key: "F2",
          run: () => {
            run(rename);
            return true;
          },
        },
        {
          key: "Mod-Shift-o",
          run: () => {
            run(outline);
            return true;
          },
        },
        {
          key: "Mod-Alt-f",
          run: () => {
            run(format);
            return true;
          },
        },
        indentWithTab,
      ]),
      EditorView.domEventHandlers({
        mousedown(e, v) {
          if (e.button === 0 && (e.ctrlKey || e.metaKey)) {
            const pos = v.posAtCoords({ x: e.clientX, y: e.clientY });
            if (pos !== null) {
              e.preventDefault();
              v.dispatch({ selection: { anchor: pos } });
              run(() => definitions(pos));
              return true;
            }
          }
          return false;
        },
      }),
      EditorView.updateListener.of((update) => {
        if (!update.docChanged) return;
        revision++;
        // Serialize a large document once after a burst of input, instead of on every key.
        clearTimeout(syncTimer);
        syncTimer = setTimeout(() => {
          const text = view.state.doc.toString();
          if (!replacing) session.change(text);
          const nextLarge = largeDocument(text);
          if (nextLarge !== large) {
            large = nextLarge;
            view.dispatch({
              effects: language.reconfigure(large ? [] : python()),
            });
            if (large) {
              showDiagnostics([]);
              status(tr("largeFile"));
            }
          }
          if (file)
            run(async () => {
              const r = await call({ action: "sync", text });
              version = r.version;
            });
        }, 180);
      }),
    ],
  }),
});
large = largeDocument(session.value);
view.contentDOM.setAttribute("aria-label", tr("editor"));
session.onReplace((text) => {
  clearTimeout(syncTimer);
  replacing = true;
  view.dispatch({
    changes: { from: 0, to: view.state.doc.length, insert: text },
  });
  replacing = false;
});
orca.on("editor.flush", async () => {
  clearTimeout(syncTimer);
  session.change(view.state.doc.toString());
  await session.flush();
});
orca.on("theme", (t) =>
  view.dispatch({
    effects: theme.reconfigure(colors(t.colorScheme === "dark")),
  }),
);
let typographyGeneration = 0;
function applyTypography(value: Typography) {
  if (value)
    view.dispatch({ effects: typography.reconfigure(fontExtensions(value)) });
}
orca.plugin.on("python.typography", (value) => {
  typographyGeneration++;
  applyTypography(value);
});
const initialTypography = typographyGeneration;
run(async () => {
  const r = await call({ action: "typography" });
  if (initialTypography === typographyGeneration) applyTypography(r.typography);
});

function showDiagnostics(rows: any[]) {
  diagnosticRows = isLarge() ? [] : rows;
  view.dispatch(
    setDiagnostics(
      view.state,
      diagnosticRows.slice(0, 1000).map((d) => ({
        from: offset(d.range.start),
        to: Math.max(offset(d.range.start), offset(d.range.end)),
        severity:
          (["info", "error", "warning", "info", "hint"] as const)[
            d.severity || 1
          ] || "info",
        message: d.message,
        source: "Pyright",
      })),
    ),
  );
  el("diagnostics").classList.toggle("has-problems", !!diagnosticRows.length);
  el("diagnostics").setAttribute(
    "aria-label",
    tr("diagnostics") + " (" + diagnosticRows.length + ")",
  );
  if (panelIs(tr("diagnostics"))) drawProblems();
}
orca.plugin.on("python.diagnostics", (d) => {
  if (
    file &&
    samePath(d.path, file) &&
    (d.version === undefined || d.version >= version)
  )
    showDiagnostics(d.diagnostics);
});
orca.plugin.on("python.status", (d) =>
  status(d.key ? tr(d.key) : d.message, true),
);
orca.plugin.on("python.reveal", (d) => {
  if (file && samePath(d.path, file)) run(() => consumeReveal(d));
});
function locations(result: any): Location[] {
  return (Array.isArray(result) ? result : result ? [result] : []).map(
    (r: any) =>
      r.targetUri
        ? { uri: r.targetUri, range: r.targetSelectionRange || r.targetRange }
        : r,
  );
}
function targetPath(value: string) {
  const url = new URL(value);
  return (
    (url.hostname ? "//" + url.hostname : "") +
    decodeURIComponent(url.pathname).replace(/^\/([A-Za-z]:)/, "$1")
  );
}
async function navigate(location: Location) {
  if (samePath(targetPath(location.uri), file)) {
    reveal(location.range.start);
    return;
  }
  await call({
    action: "open",
    uri: location.uri,
    position: location.range.start,
  });
}
function showLocations(title: string, items: Location[]) {
  const box = list(title, items.length);
  if (!items.length) state(box, "empty", tr("empty"));
  paged(box, items, (item) => {
    const full = targetPath(item.uri),
      label = full.replace(/\\/g, "/").split("/").slice(-2).join("/");
    const b = row(
      box,
      label,
      () => navigate(item),
      String(item.range.start.line + 1),
    );
    b.title = full;
  });
}
async function definitions(pos = view.state.selection.main.head) {
  status(tr("loading"));
  const result = locations(await feature("definition", { position: at(pos) }));
  if (result.length === 1) await navigate(result[0]);
  else {
    showLocations(tr("definitions"), result);
    status(tr("connected"));
  }
}
async function references() {
  const position = at(view.state.selection.main.head);
  await loadPanel(
    tr("references"),
    async () =>
      locations(
        await feature("references", {
          position,
          context: { includeDeclaration: true },
        }),
      ),
    (items) => showLocations(tr("references"), items),
    references,
  );
}
async function outline() {
  await loadPanel(
    tr("outline"),
    () => feature("documentSymbol"),
    (result) => {
      const items: { name: string; range: any; depth: number }[] = [];
      function add(rows: any[], depth = 0) {
        for (const s of rows || []) {
          const range = s.selectionRange || s.range || s.location?.range;
          if (range) items.push({ name: s.name, range, depth });
          if (s.children) add(s.children, depth + 1);
        }
      }
      add(result);
      const box = list(tr("outline"), items.length);
      if (!items.length) state(box, "empty", tr("empty"));
      paged(box, items, (s) =>
        row(
          box,
          s.name,
          () => reveal(s.range.start),
          String(s.range.start.line + 1),
          "outline",
          s.depth,
        ),
      );
    },
    outline,
  );
}
function drawProblems() {
  const box = list(tr("diagnostics"), diagnosticRows.length);
  if (!diagnosticRows.length)
    state(box, "empty", isLarge() ? tr("largeFile") : tr("noProblems"));
  paged(box, diagnosticRows, (d) =>
    row(
      box,
      d.message,
      () => reveal(d.range.start),
      String(d.range.start.line + 1),
      "diagnostics",
    ),
  );
}
async function problems() {
  if (isLarge()) {
    drawProblems();
    return;
  }
  await loadPanel(
    tr("diagnostics"),
    async () =>
      call({ action: "diagnostics", text: view.state.doc.toString() }),
    (reply) => {
      showDiagnostics(reply.diagnostics || []);
      drawProblems();
    },
    problems,
  );
}
function edits(changes: any[]) {
  return changes
    .map((e) => ({
      from: offset(e.range.start),
      to: offset(e.range.end),
      insert: e.newText,
    }))
    .sort((a, b) => a.from - b.from);
}
async function rename() {
  if (session.readOnly) throw new Error(tr("readOnly"));
  const pos = at(view.state.selection.main.head),
    rev = revision,
    box = list(tr("rename"));
  const input = form(box, "newName", "preview", async (value) => {
    if (!/^[A-Za-z_]\w*$/.test(value)) throw new Error(tr("invalidName"));
    if (rev !== revision) throw new Error(tr("changed"));
    await loadPanel(
      tr("renamePreview"),
      () => feature("rename", { position: pos, newName: value }),
      (result) => {
        const groups: Record<string, any[]> = result?.changes || {};
        for (const dc of result?.documentChanges || []) {
          if (!dc.textDocument) throw new Error(tr("fileOperations"));
          groups[dc.textDocument.uri] = dc.edits;
        }
        const own = Object.entries(groups).filter(([u]) =>
          samePath(targetPath(u), file),
        );
        const preview = list(tr("renamePreview"));
        note(
          preview,
          tr("editCount", {
            edits: Object.values(groups).reduce((n, es) => n + es.length, 0),
            files: Object.keys(groups).length,
          }),
        );
        if (Object.keys(groups).length > own.length) {
          note(preview, tr("crossRename"));
          for (const [u, es] of Object.entries(groups))
            if (es.length)
              row(
                preview,
                targetPath(u),
                () => navigate({ uri: u, range: es[0].range }),
                String(es.length),
              );
        } else if (own.length)
          row(
            preview,
            tr("apply"),
            () => {
              if (rev !== revision) throw new Error(tr("changed"));
              view.dispatch({ changes: edits(own.flatMap(([, es]) => es)) });
              el("results").hidden = true;
            },
            "",
            "rename",
          );
        else state(preview, "empty", tr("empty"));
      },
      rename,
    );
  });
  input.focus();
}
async function format() {
  if (session.readOnly) throw new Error(tr("readOnly"));
  const result = await feature("formatting", {
    options: { tabSize: 4, insertSpaces: true },
  });
  if (result?.length) view.dispatch({ changes: edits(result) });
}
let connecting: Promise<void> | undefined;
function connect(path?: string): Promise<void> {
  if (connecting) return connecting;
  connecting = (async () => {
    status(tr("connecting"));
    const reply = await call({
      action: "bind",
      text: view.state.doc.toString(),
      path: path || file || undefined,
    });
    if (reply.error) {
      status(reply.error, true);
      const box = list(tr("selectFile"));
      note(box, reply.error);
      for (const candidate of reply.candidates || [])
        row(box, candidate, () => connect(candidate));
      form(box, "absolutePath", "connectPath", (value) => connect(value));
      return;
    }
    file = reply.path;
    version = reply.version;
    const name = file.replace(/\\/g, "/").split("/").pop();
    status(name + " · " + (isLarge() ? tr("largeFile") : tr("readyOnDemand")));
    showDiagnostics(reply.diagnostics || []);
    await consumeReveal(reply.reveal);
    if (panelIs(tr("selectFile"))) el("results").hidden = true;
  })().finally(() => {
    connecting = undefined;
  });
  return connecting;
}
toolbar({
  connect,
  definition: () => definitions(),
  references,
  outline,
  diagnostics: problems,
  rename,
  format,
});
window.addEventListener("focus", () => {
  if (file)
    run(async () => consumeReveal((await call({ action: "reveal" })).reveal));
});
window.addEventListener(
  "pagehide",
  () => {
    clearTimeout(syncTimer);
    void call({ action: "close" }).catch(() => {});
    session.dispose();
    view.destroy();
  },
  { once: true },
);
run(() => connect());
