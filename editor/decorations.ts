import { StateEffect, StateField } from "@codemirror/state";
import {
  Decoration,
  EditorView,
  ViewPlugin,
  WidgetType,
  type DecorationSet,
  type ViewUpdate,
} from "@codemirror/view";
import { largeDocument } from "../src/limits";
import type { Settings } from "../src/settings";
import { decodeSemanticTokens, mapInlayHints, type Inlay } from "./lsp-model";
export const refreshDecorations = StateEffect.define<null>();
const resultEffect = StateEffect.define<{
  kind: "semantic" | "inlay";
  value: DecorationSet;
}>();
const field = StateField.define<{
  semantic: DecorationSet;
  inlay: DecorationSet;
}>({
  create: () => ({ semantic: Decoration.none, inlay: Decoration.none }),
  update(value, tr) {
    if (tr.docChanged || tr.effects.some((e) => e.is(refreshDecorations)))
      value = { semantic: Decoration.none, inlay: Decoration.none };
    for (const e of tr.effects)
      if (e.is(resultEffect))
        value = { ...value, [e.value.kind]: e.value.value };
    return value;
  },
  provide: (field) => [
    EditorView.decorations.from(field, (value) => value.semantic),
    EditorView.decorations.from(field, (value) => value.inlay),
  ],
});
export const lspDecorationField = field;
export class InlayWidget extends WidgetType {
  constructor(readonly hint: Inlay) {
    super();
  }
  eq(other: InlayWidget) {
    return JSON.stringify(this.hint) === JSON.stringify(other.hint);
  }
  toDOM() {
    const dom = document.createElement("span");
    dom.className = "py-inlay-hint";
    dom.textContent =
      (this.hint.paddingLeft ? "\u2009" : "") +
      this.hint.text +
      (this.hint.paddingRight ? "\u2009" : "");
    dom.setAttribute("aria-hidden", "true");
    return dom;
  }
  ignoreEvent() {
    return true;
  }
}
export function lspDecorations(options: {
  settings: () => Settings;
  connected: () => boolean;
  request: (
    kind: "semantic" | "inlay",
    text: string,
    signal: AbortSignal,
  ) => Promise<any>;
  unsupported: (kind: "semantic" | "inlay", message: string) => void;
  register?: (refresh: () => Promise<void>) => void;
}) {
  return [
    field,
    ViewPlugin.fromClass(
      class {
        timer?: ReturnType<typeof setTimeout>;
        generation = 0;
        destroyed = false;
        controllers = new Map<string, AbortController>();
        constructor(readonly view: EditorView) {
          this.schedule();
          options.register?.(async () => {
            this.schedule();
            clearTimeout(this.timer);
            await this.refresh();
          });
        }
        update(update: ViewUpdate) {
          if (
            update.docChanged ||
            update.transactions.some((tr) =>
              tr.effects.some((e) => e.is(refreshDecorations)),
            )
          )
            this.schedule();
        }
        schedule() {
          this.generation++;
          clearTimeout(this.timer);
          for (const controller of this.controllers.values())
            controller.abort();
          this.controllers.clear();
          this.timer = setTimeout(() => this.refresh(), 250);
        }
        async refresh() {
          if (!options.connected() || this.destroyed) return;
          const text = this.view.state.doc.toString();
          if (largeDocument(text)) return;
          const settings = options.settings();
          await Promise.allSettled([
            ...(settings.semanticHighlighting
              ? [this.load("semantic", text)]
              : []),
            ...(settings.inlayHints ? [this.load("inlay", text)] : []),
          ]);
        }
        async load(kind: "semantic" | "inlay", text: string) {
          const generation = this.generation,
            controller = new AbortController();
          this.controllers.set(kind, controller);
          try {
            const reply = await options.request(kind, text, controller.signal);
            if (
              controller.signal.aborted ||
              this.destroyed ||
              generation !== this.generation
            )
              return;
            if (reply.unsupported) {
              options.unsupported(kind, reply.unsupported);
              return;
            }
            const marks =
              kind === "semantic"
                ? decodeSemanticTokens(
                    text,
                    reply.result?.data,
                    reply.legend || { tokenTypes: [], tokenModifiers: [] },
                  ).map((s) =>
                    Decoration.mark({
                      class: [
                        "sem-tok",
                        "sem-" + s.type,
                        ...s.modifiers.map((m) => "sem-mod-" + m),
                      ].join(" "),
                    }).range(s.from, s.to),
                  )
                : mapInlayHints(text, reply.result).map((h) =>
                    Decoration.widget({
                      widget: new InlayWidget(h),
                      side: 1,
                    }).range(h.pos),
                  );
            this.view.dispatch({
              effects: resultEffect.of({
                kind,
                value: Decoration.set(marks, true),
              }),
            });
          } catch (error) {
            if (
              !controller.signal.aborted &&
              !this.destroyed &&
              generation === this.generation
            )
              options.unsupported(kind, String(error));
          } finally {
            if (this.controllers.get(kind) === controller)
              this.controllers.delete(kind);
          }
        }
        destroy() {
          this.destroyed = true;
          clearTimeout(this.timer);
          for (const controller of this.controllers.values())
            controller.abort();
          this.controllers.clear();
        }
      },
    ),
  ];
}
