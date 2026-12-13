import { basicSetup } from "codemirror";
import {
  EditorState,
  Compartment,
  StateEffect,
  StateField,
  Text,
  Prec,
} from "@codemirror/state";
import {
  EditorView,
  keymap,
  hoverTooltip,
  showTooltip,
  type Tooltip,
} from "@codemirror/view";
import { applyCompletion, signatureParams } from "./completion";
import { renderHover } from "./hover";
import { hoverContentBlocks } from "./hover-model";
import { unfoldForPosition } from "./folding";
import { jumpable } from "./jumpable";
import { lspDecorations, refreshDecorations } from "./decorations";
import { defaults, normalizeSettings, type Settings } from "../src/settings";
import type { ProblemSummary } from "../src/problems";
import {
  autocompletion,
  closeCompletion,
  type CompletionContext,
} from "@codemirror/autocomplete";
import { setDiagnostics } from "@codemirror/lint";
import { indentWithTab } from "@codemirror/commands";
import type { Position, Location, Request } from "../src/protocol";
import type { Typography } from "../src/typography";
import { start } from "./sync";
import { isChinese, resolveUiLocale } from "../src/i18n";
import { largeDocument } from "../src/limits";
import { shortcutKeymap } from "./shortcuts";
import { browserPlatform, parseKeybinding } from "../src/keybindings";
import { recordShortcut } from "./recording";
import {
  actionUnavailable,
  isEditorAction,
  type ActionState,
} from "../src/editorActions";
import {
  theme,
  typography,
  colors,
  fontExtensions,
  pythonWithHighlighting,
} from "./appearance";
import {
  el,
  tr,
  status,
  cursorStatus,
  runtimeStatus,
  run,
  list,
  row,
  note,
  state,
  loadPanel,
  paged,
  form,
  editorActions,
  panelIs,
  editorLocale,
  setEditorLocale,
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
const call = (input: Request, signal?: AbortSignal) => {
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
        editorState: actionState(),
        locale: editorLocale(),
        metrics: memory
          ? {
              usedJSHeapSize: memory.usedJSHeapSize,
              totalJSHeapSize: memory.totalJSHeapSize,
              jsHeapSizeLimit: memory.jsHeapSizeLimit,
            }
          : undefined,
      }),
    ),
    { timeoutMs: 120000, signal },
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
let settings: Settings = { ...defaults };
let refreshLspLayers: () => Promise<void> = async () => {};
let problemSummary: ProblemSummary = { items: [], total: 0, truncated: false };
const actionKeys = new Compartment();
const interfacePhrases = new Compartment();
let contextActions: ReturnType<typeof editorActions> | undefined;
let recording: { token: string; dispose: () => void } | undefined;
let languageService: boolean | undefined;
let formatter: boolean | undefined;
let detectedPythonVersion: string | null = null;
const renameLock = new Compartment();
let lockToken = "";
let lockTimer: ReturnType<typeof setTimeout>;
let signatureTimer: ReturnType<typeof setTimeout>;
let signatureActive = false;
const signatureEffect = StateEffect.define<Tooltip | null>();
const signatureField = StateField.define<Tooltip | null>({
  create: () => null,
  update(value, tr) {
    if (tr.docChanged || tr.selection) value = null;
    for (const effect of tr.effects)
      if (effect.is(signatureEffect)) value = effect.value;
    return value;
  },
  provide: (field) => showTooltip.from(field),
});
const actionEffect = StateEffect.define<Tooltip | null>();
const actionField = StateField.define<Tooltip | null>({
  create: () => null,
  update(value, tr) {
    if (
      tr.docChanged ||
      tr.selection ||
      tr.effects.some((e) => e.is(refreshDecorations))
    )
      value = null;
    for (const e of tr.effects) if (e.is(actionEffect)) value = e.value;
    return value;
  },
  provide: (field) => showTooltip.from(field),
});
const language = new Compartment();
const session = await start();
let bom = session.value.startsWith("\uFEFF");
const lineEndings = new Compartment();
const bufferText = () => (bom ? "\uFEFF" : "") + view.state.sliceDoc();
const isLarge = () =>
  large || view.state.doc.length > 1_000_000 || view.state.doc.lines > 5000;
function actionState(): ActionState {
  return {
    connected: !!file,
    readOnly: session.readOnly || !!lockToken,
    large: isLarge(),
    languageService,
    formatter,
  };
}
function moveContextCursor(x: number, y: number) {
  const pos = view.posAtCoords({ x, y });
  if (
    pos !== null &&
    !view.state.selection.ranges.some(
      (range) => pos >= range.from && pos <= range.to,
    )
  )
    view.dispatch({ selection: { anchor: pos } });
}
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
    effects: [
      ...unfoldForPosition(view.state, pos),
      EditorView.scrollIntoView(pos, { y: "center" }),
    ],
  });
  const cursor = tr("cursor", { line: p.line + 1, column: p.character + 1 });
  view.contentDOM.setAttribute(
    "aria-label",
    tr("editor") + " " + file + " " + cursor,
  );
  status("");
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
    text: bufferText(),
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
  const contents = result.contents;
  if (!hoverContentBlocks(contents).length) return null;
  return {
    pos: result.range ? offset(result.range.start) : word?.from || pos,
    end: result.range ? offset(result.range.end) : word?.to,
    create(hoverView) {
      return { dom: renderHover(hoverView, contents) };
    },
  };
});
async function complete(ctx: CompletionContext) {
  if (!file || isLarge() || !settings.completion) return null;
  const word = ctx.matchBefore(/[\w]+/);
  if (
    !ctx.explicit &&
    !word &&
    view.state.doc.sliceString(ctx.pos - 1, ctx.pos) !== "."
  )
    return null;
  const completionRevision = revision;
  const result = await feature("completion", {
    position: at(ctx.pos),
    context: { triggerKind: 1 },
  }).catch(() => null);
  if (
    ctx.aborted ||
    !result ||
    completionRevision !== revision ||
    !settings.completion
  )
    return null;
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
      apply: (v: EditorView, c: any, from: number, to: number) =>
        run(async () => {
          if (
            session.readOnly ||
            lockToken ||
            completionRevision !== revision ||
            !settings.completion
          )
            return;
          const rev = revision;
          let item = i;
          if (i.data !== undefined) {
            const reply = await call({ action: "completionResolve", item: i });
            item = { ...i, ...reply.result };
          }
          if (rev !== revision || !settings.completion) return;
          applyCompletion(v, c, item, from, to, editorLocale());
        }),
      info:
        typeof i.documentation === "string"
          ? i.documentation
          : i.documentation?.value,
    })),
    validFor: () => false,
  };
}
function editorPhrases() {
  return EditorState.phrases.of(
    isChinese(editorLocale())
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
  );
}
const view = new EditorView({
  parent: el("editor"),
  state: EditorState.create({
    doc: session.value.replace(/^\uFEFF/, ""),
    extensions: [
      basicSetup,
      lineEndings.of(
        EditorState.lineSeparator.of(
          session.value.includes("\r\n") ? "\r\n" : "\n",
        ),
      ),
      renameLock.of([]),
      signatureField,
      actionField,
      lspDecorations({
        register: (refresh) => {
          refreshLspLayers = refresh;
        },
        settings: () => settings,
        connected: () => !!file,
        request: (kind, text, signal) =>
          call(
            {
              action: "decorations",
              kind,
              text: (bom ? "\uFEFF" : "") + text,
              range: {
                start: { line: 0, character: 0 },
                end: at(view.state.doc.length),
              },
            },
            signal,
          ),
        unsupported: (_kind, message) => {
          status(message, true);
        },
      }),
      language.of(largeDocument(session.value) ? [] : pythonWithHighlighting()),
      hover,
      jumpable({
        enabled: () => !!file && !isLarge(),
        definition: async (pos) => {
          if (largeDocument(bufferText())) return false;
          const result = await feature("definition", { position: at(pos) });
          return locations(result).length > 0;
        },
      }),
      interfacePhrases.of(editorPhrases()),
      autocompletion({ override: [complete] }),
      theme.of(colors(document.documentElement.classList.contains("dark"))),
      typography.of([]),
      EditorState.readOnly.of(session.readOnly),
      EditorView.editable.of(!session.readOnly),
      Prec.highest(
        actionKeys.of(
          shortcutKeymap(
            settings.keybindings,
            (action) => run(() => actions[action]()),
            browserPlatform(),
          ),
        ),
      ),
      keymap.of([
        {
          key: "Mod-.",
          run: () => {
            run(codeActions);
            return true;
          },
        },
        {
          key: "Mod-Shift-Space",
          run: () => {
            run(() => signatureHelp());
            return true;
          },
        },
        {
          key: "Escape",
          run: () => {
            signatureActive = false;
            view.dispatch({ effects: signatureEffect.of(null) });
            view.dispatch({ effects: actionEffect.of(null) });
            return false;
          },
        },
        indentWithTab,
      ]),
      EditorView.domEventHandlers({
        mousedown(e, v) {
          if (e.button === 2) {
            moveContextCursor(e.clientX, e.clientY);
            e.preventDefault();
            return true;
          }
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
        if (update.docChanged || update.selectionSet) {
          updateStatusBar();
          clearTimeout(signatureTimer);
          const head = update.state.selection.main.head;
          const trigger = update.docChanged
            ? update.state.doc.sliceString(Math.max(0, head - 1), head)
            : "";
          if (trigger === ")") signatureActive = false;
          else if (
            !isLarge() &&
            (trigger === "(" || trigger === "," || signatureActive)
          )
            signatureTimer = setTimeout(
              () =>
                run(() =>
                  signatureHelp(
                    trigger === "(" || trigger === "," ? trigger : undefined,
                  ),
                ),
              220,
            );
        }
        if (!update.docChanged) return;
        revision++;
        // Serialize a large document once after a burst of input, instead of on every key.
        clearTimeout(syncTimer);
        syncTimer = setTimeout(() => {
          const text = bufferText();
          if (!replacing) session.change(text);
          const nextLarge = largeDocument(text);
          if (nextLarge !== large) {
            large = nextLarge;
            view.dispatch({
              effects: language.reconfigure(
                large ? [] : pythonWithHighlighting(),
              ),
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
function updateStatusBar() {
  const position = at(view.state.selection.main.head);
  cursorStatus(position.line + 1, position.character + 1);
  runtimeStatus(detectedPythonVersion);
}
updateStatusBar();
async function signatureHelp(trigger?: string) {
  if (!file || isLarge() || lockToken) return;
  const rev = revision,
    head = view.state.selection.main.head;
  const result = await feature(
    "signatureHelp",
    signatureParams(at(head), trigger, signatureActive),
  );
  if (rev !== revision || head !== view.state.selection.main.head) return;
  const signature = result?.signatures?.[result.activeSignature || 0];
  signatureActive = !!signature;
  view.dispatch({
    effects: signatureEffect.of(
      signature
        ? {
            pos: head,
            above: true,
            create() {
              const dom = document.createElement("div");
              dom.className = "py-hover";
              dom.setAttribute("role", "status");
              dom.setAttribute("aria-label", tr("signature"));
              const parameter =
                signature.parameters?.[
                  signature.activeParameter ?? result.activeParameter ?? 0
                ]?.label;
              const span = Array.isArray(parameter)
                ? parameter
                : typeof parameter === "string"
                  ? [
                      signature.label.indexOf(parameter),
                      signature.label.indexOf(parameter) + parameter.length,
                    ]
                  : null;
              if (span && span[0] >= 0) {
                const active = document.createElement("strong");
                active.textContent = signature.label.slice(span[0], span[1]);
                dom.append(
                  signature.label.slice(0, span[0]),
                  active,
                  signature.label.slice(span[1]),
                );
              } else dom.textContent = signature.label;
              const docs =
                typeof signature.documentation === "string"
                  ? signature.documentation
                  : signature.documentation?.value;
              if (docs) {
                const p = document.createElement("p");
                p.textContent = docs;
                dom.append(p);
              }
              return { dom };
            },
          }
        : null,
    ),
  });
}
view.contentDOM.setAttribute("aria-label", tr("editor"));
session.onReplace((text) => {
  clearTimeout(syncTimer);
  replacing = true;
  bom = text.startsWith("\uFEFF");
  view.dispatch({
    changes: {
      from: 0,
      to: view.state.doc.length,
      insert: Text.of(text.replace(/^\uFEFF/, "").split(/\r\n|\r|\n/)),
    },
    effects: lineEndings.reconfigure(
      EditorState.lineSeparator.of(text.includes("\r\n") ? "\r\n" : "\n"),
    ),
  });
  replacing = false;
});
orca.on("editor.flush", async () => {
  clearTimeout(syncTimer);
  session.change(bufferText());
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
  diagnosticRows = isLarge() || !settings.diagnostics ? [] : rows;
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
  if (panelIs(tr("diagnostics"))) drawProblems();
}
orca.plugin.on("python.diagnostics", (d) => {
  if (
    file &&
    samePath(d.path, file) &&
    (d.version === undefined || d.version >= version)
  ) {
    showDiagnostics(d.diagnostics);
    view.dispatch({ effects: refreshDecorations.of(null) });
  }
});
orca.plugin.on("python.languageServer", (service) => {
  languageService = !!service.executable;
  if (file) view.dispatch({ effects: refreshDecorations.of(null) });
});
orca.plugin.on("python.tools", (tools) => {
  languageService = tools.languageServer.installed;
  formatter = tools.ruff.installed;
});
orca.plugin.on("python.problems", (summary) => {
  problemSummary = summary;
  if (panelIs(tr("diagnostics"))) drawProblems();
});
function applySettings(value: Settings) {
  settings = normalizeSettings(value, browserPlatform());
  setEditorLocale(resolveUiLocale(settings.uiLanguage, orca.locale));
  view.dispatch({
    effects: [
      actionKeys.reconfigure(
        shortcutKeymap(
          settings.keybindings,
          (action) => run(() => actions[action]()),
          browserPlatform(),
        ),
      ),
      interfacePhrases.reconfigure(editorPhrases()),
    ],
  });
  contextActions?.refresh();
  updateStatusBar();
  if (!settings.completion) closeCompletion(view);
  view.dispatch({ effects: refreshDecorations.of(null) });
  if (!settings.diagnostics) showDiagnostics([]);
  else if (file && !isLarge())
    run(async () => {
      const r = await call({ action: "diagnostics", text: bufferText() });
      showDiagnostics(r.diagnostics || []);
    });
}
orca.plugin.on("python.settings", ({ settings }) => applySettings(settings));
orca.plugin.on("python.draftCheck", (check) => {
  if (!file || !check.paths.some((p) => samePath(p, file))) return;
  lockToken = check.token;
  clearTimeout(syncTimer);
  view.dispatch({
    effects: renameLock.reconfigure([
      EditorState.readOnly.of(true),
      EditorView.editable.of(false),
    ]),
  });
  clearTimeout(lockTimer);
  lockTimer = setTimeout(() => unlockRename(check.token), 15000);
  run(() =>
    call({
      action: "draftSnapshot",
      token: check.token,
      text: bufferText(),
      readOnly: session.readOnly,
    }),
  );
});
function unlockRename(token: string) {
  if (lockToken !== token) return;
  clearTimeout(lockTimer);
  lockToken = "";
  view.dispatch({ effects: renameLock.reconfigure([]) });
}
orca.plugin.on("python.draftRelease", (d) => unlockRename(d.token));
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
  const box = list(tr("diagnostics"), problemSummary.total);
  if (!problemSummary.items.length) state(box, "empty", tr("noProblems"));
  if (problemSummary.truncated) note(box, tr("problemsCapped"));
  paged(box, problemSummary.items, (d) =>
    row(
      box,
      d.relativePath + ":" + (d.range.start.line + 1) + " · " + d.message,
      () => navigate({ uri: d.uri, range: d.range }),
      d.source,
      "diagnostics",
    ),
  );
}
async function problems() {
  await loadPanel(
    tr("diagnostics"),
    async () => {
      if (!isLarge()) await call({ action: "diagnostics", text: bufferText() });
      return call({ action: "problems" });
    },
    (reply) => {
      problemSummary = reply.summary;
      drawProblems();
    },
    problems,
  );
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
      () =>
        call({
          action: "renamePreview",
          position: pos,
          newName: value,
          text: bufferText(),
        }),
      (result) => {
        const preview = list(tr("renamePreview"));
        note(
          preview,
          tr("editCount", {
            edits: result.files.reduce((n: number, f: any) => n + f.edits, 0),
            files: result.files.length,
          }),
        );
        if (!result.files.length) {
          state(preview, "empty", tr("empty"));
          return;
        }
        note(preview, tr("renameWarning"));
        for (const f of result.files)
          row(
            preview,
            f.path,
            () => {},
            tr("affectedLines", { lines: f.lines }),
          );
        let busy = false;
        row(
          preview,
          tr("applyDisk"),
          async () => {
            if (busy) return;
            if (rev !== revision) throw new Error(tr("changed"));
            busy = true;
            preview
              .querySelectorAll("button")
              .forEach((b) => (b.disabled = true));
            const progress = document.createElement("p");
            progress.setAttribute("role", "status");
            progress.textContent = tr("loading");
            preview.append(progress);
            try {
              await call({
                action: "renameApply",
                token: result.token,
                text: bufferText(),
              });
              status(tr("renameApplied"));
              el("results").hidden = true;
            } catch (e: any) {
              progress.setAttribute("role", "alert");
              progress.textContent = e.message || tr("failed");
              busy = false;
              preview
                .querySelectorAll("button")
                .forEach((b) => (b.disabled = false));
            }
          },
          "",
          "rename",
        );
        row(preview, tr("cancel"), async () => {
          await call({ action: "renameCancel" });
          el("results").hidden = true;
        });
      },
      rename,
    );
  });
  input.focus();
}
async function codeActions() {
  if (!file) throw new Error(tr("notConnected"));
  if (isLarge() || largeDocument(bufferText()))
    throw new Error(tr("largeFile"));
  if (session.readOnly || lockToken) throw new Error(tr("readOnly"));
  const rev = revision,
    selection = view.state.selection.main;
  const reply = await call({
    action: "codeActions",
    text: bufferText(),
    range: { start: at(selection.from), end: at(selection.to) },
  });
  if (rev !== revision || selection !== view.state.selection.main) return;
  view.dispatch({
    effects: actionEffect.of({
      pos: selection.head,
      above: false,
      create() {
        const dom = document.createElement("div");
        dom.className = "py-actions";
        dom.setAttribute("role", "menu");
        dom.setAttribute("aria-label", tr("codeActions"));
        const items = reply.items || [];
        if (!items.length) {
          const empty = document.createElement("p");
          empty.textContent = reply.unsupported || tr("noActions");
          dom.append(empty);
        }
        for (const item of items) {
          const button = document.createElement("button");
          button.type = "button";
          button.setAttribute("role", "menuitem");
          const title = document.createElement("span"),
            kind = document.createElement("small");
          title.textContent = item.title;
          kind.textContent = item.kind;
          button.append(title, kind);
          button.onclick = () =>
            run(async () => {
              if (rev !== revision) throw new Error(tr("actionChanged"));
              view.dispatch({ effects: actionEffect.of(null) });
              const preview = await call({
                action: "codeActionPreview",
                token: reply.token,
                index: item.index,
                text: bufferText(),
              });
              if (rev !== revision) throw new Error(tr("actionChanged"));
              const box = list(tr("codeActions"));
              note(box, tr("renameWarning"));
              for (const f of preview.files) note(box, f.path);
              let busy = false;
              row(box, tr("applyAction"), async () => {
                if (busy) return;
                if (rev !== revision) throw new Error(tr("actionChanged"));
                busy = true;
                box
                  .querySelectorAll("button")
                  .forEach((b) => (b.disabled = true));
                try {
                  await call({
                    action: "codeActionApply",
                    token: preview.token,
                    text: bufferText(),
                  });
                  status(tr("actionApplied"));
                  el("results").hidden = true;
                } catch (error: any) {
                  note(box, error.message);
                }
              });
              row(box, tr("cancel"), async () => {
                await call({ action: "renameCancel" });
                el("results").hidden = true;
              });
            });
          dom.append(button);
        }
        dom.addEventListener("keydown", (e) => {
          const buttons = [...dom.querySelectorAll("button")],
            i = buttons.indexOf(document.activeElement as HTMLButtonElement);
          if (e.key === "ArrowDown" || e.key === "ArrowUp") {
            buttons[
              (i + (e.key === "ArrowDown" ? 1 : -1) + buttons.length) %
                buttons.length
            ]?.focus();
            e.preventDefault();
          }
          if (e.key === "Escape") {
            view.dispatch({ effects: actionEffect.of(null) });
            view.focus();
            e.preventDefault();
          }
        });
        queueMicrotask(() => dom.querySelector("button")?.focus());
        return { dom };
      },
    }),
  });
}
async function format() {
  if (session.readOnly) throw new Error(tr("readOnly"));
  if (isLarge()) throw new Error(tr("largeFile"));
  if (!file) throw new Error(tr("notConnected"));
  const rev = revision;
  status(tr("loading"));
  const result = await call({ action: "format", text: bufferText() });
  if (rev !== revision) throw new Error(tr("changed"));
  if (lockToken) return;
  if (result.text !== bufferText())
    view.dispatch({
      changes: {
        from: 0,
        to: view.state.doc.length,
        insert: result.text.replace(/^\uFEFF/, ""),
      },
      userEvent: "input.format",
    });
  status(tr("readyOnDemand"));
}
let connecting: Promise<void> | undefined;
function connect(path?: string): Promise<void> {
  if (connecting) return connecting;
  connecting = (async () => {
    status(tr("connecting"));
    const reply = await call({
      action: "bind",
      text: bufferText(),
      readOnly: session.readOnly,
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
    detectedPythonVersion = null;
    const boundPath = file;
    void call({ action: "runtimeInfo" })
      .then((info) => {
        if (file !== boundPath) return;
        detectedPythonVersion =
          typeof info.pythonVersion === "string" ? info.pythonVersion : null;
        updateStatusBar();
      })
      .catch(() => {
        if (file === boundPath) {
          detectedPythonVersion = null;
          updateStatusBar();
        }
      });
    languageService = reply.actionSupport?.languageService;
    formatter = reply.actionSupport?.formatter;
    applySettings(reply.settings || settings);
    version = reply.version;
    const name = file.replace(/\\/g, "/").split("/").pop();
    status(name + " · " + (isLarge() ? tr("largeFile") : tr("readyOnDemand")));
    showDiagnostics(reply.diagnostics || []);
    problemSummary = (await call({ action: "problems" })).summary;
    await consumeReveal(reply.reveal);
    if (panelIs(tr("selectFile"))) el("results").hidden = true;
    await refreshLspLayers();
  })().finally(() => {
    connecting = undefined;
  });
  return connecting;
}
const actions = {
  connect,
  definition: () => definitions(),
  references,
  outline,
  diagnostics: problems,
  rename,
  format,
  codeActions,
};
contextActions = editorActions({
  actions,
  editor: view.dom,
  focus: () => view.focus(),
  moveCursor: moveContextCursor,
  connected: () => !!file,
  unavailable: (action) => actionUnavailable(action, actionState()),
  shortcut: (action) =>
    parseKeybinding(settings.keybindings[action], browserPlatform())!.label,
});
orca.plugin.on("python.command", (command) => {
  if (command.action === "recordKey") {
    recording?.dispose();
    contextActions?.close();
    recording = {
      token: command.token,
      ...recordShortcut(
        view.dom,
        () => view.focus(),
        async (binding) => {
          const reply = await call({
            action: "recordedShortcut",
            token: command.token,
            binding,
          });
          recording = undefined;
          if (reply.error) status(reply.error, true);
          else status(tr("recordSaved"));
        },
        () => {
          recording = undefined;
          return call({
            action: "cancelShortcutRecording",
            token: command.token,
          });
        },
        () => call({ action: "shortcutRecorderReady", token: command.token }),
      ),
    };
    return;
  }
  if (command.action === "cancelRecord") {
    if (recording?.token === command.token) {
      recording.dispose();
      recording = undefined;
    }
    return;
  }
  const { action } = command;
  if (!isEditorAction(action)) return;
  contextActions?.close();
  const reason = actionUnavailable(action, actionState());
  if (reason) {
    status(tr(reason), true);
    return;
  }
  view.focus();
  run(actions[action]);
});
function focused() {
  run(async () => {
    const reply = await call({ action: "editorFocus" });
    if (file && !reply.bound) await connect(file);
  });
}
view.dom.addEventListener("focusin", focused);
window.addEventListener("focus", () => {
  focused();
  if (file)
    run(async () => consumeReveal((await call({ action: "reveal" })).reveal));
});
window.addEventListener(
  "pagehide",
  () => {
    recording?.dispose();
    clearTimeout(syncTimer);
    clearTimeout(signatureTimer);
    clearTimeout(lockTimer);
    void call({ action: "close" }).catch(() => {});
    session.dispose();
    view.destroy();
  },
  { once: true },
);
run(() => connect());
