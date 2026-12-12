import { snippet, type Completion } from "@codemirror/autocomplete";
import { EditorState, Transaction, Text } from "@codemirror/state";
import type { Position } from "../src/protocol";
import { t } from "../src/i18n";
export function completionOffset(
  state: EditorState,
  pos: Position,
  locale = "en",
): number {
  if (
    !pos ||
    !Number.isInteger(pos.line) ||
    !Number.isInteger(pos.character) ||
    pos.line < 0 ||
    pos.line >= state.doc.lines ||
    pos.character < 0
  )
    throw new Error(t(locale, "invalidEdits"));
  const line = state.doc.line(pos.line + 1);
  if (pos.character > line.length) throw new Error(t(locale, "invalidEdits"));
  return line.from + pos.character;
}
export function snippetTemplate(text: string) {
  return text
    .replace(/(?<!\\)\$(\d+)/g, (_m, n) => "${" + n + "}")
    .replace(
      /\$\{(\d+)\|([^}]+)\|\}/g,
      (_m, n, choices) => "${" + n + ":" + choices.split(",")[0] + "}",
    );
}
export function applyCompletion(
  view: { state: EditorState; dispatch(tr: Transaction): void },
  completion: Completion,
  item: any,
  from: number,
  to: number,
  locale = "en",
) {
  if (view.state.readOnly) return;
  const initial = view.state;
  const main = item.textEdit;
  const range = main?.range || main?.replace || main?.insert;
  if (range) {
    from = completionOffset(initial, range.start, locale);
    to = completionOffset(initial, range.end, locale);
  }
  const extra = (item.additionalTextEdits || []).map((e: any) => ({
    from: completionOffset(initial, e.range.start, locale),
    to: completionOffset(initial, e.range.end, locale),
    insert: Text.of(e.newText.split(/\r\n|\r|\n/)),
  }));
  const spans = [...extra, { from, to }].sort((a, b) => a.from - b.from);
  for (let i = 0; i < spans.length; i++)
    if (
      spans[i].to < spans[i].from ||
      (i &&
        (spans[i].from < spans[i - 1].to ||
          spans[i].from === spans[i - 1].from))
    )
      throw new Error(t(locale, "overlapEdits"));
  const imports = initial.update({ changes: extra });
  const start = imports.changes.mapPos(from, 1),
    end = imports.changes.mapPos(to, 1);
  const text = main?.newText ?? item.insertText ?? item.label;
  if (item.insertTextFormat === 2) {
    snippet(snippetTemplate(text))(
      {
        state: imports.state,
        dispatch(tr: Transaction) {
          view.dispatch(
            initial.update({
              changes: imports.changes.compose(tr.changes),
              selection: tr.selection,
              effects: tr.effects,
              annotations: Transaction.userEvent.of("input.complete"),
              scrollIntoView: true,
            }),
          );
        },
      },
      completion,
      start,
      end,
    );
  } else {
    const insertion = Text.of(text.split(/\r\n|\r|\n/));
    view.dispatch(
      initial.update(
        { changes: extra },
        {
          changes: { from: start, to: end, insert: insertion },
          selection: { anchor: start + insertion.length },
          sequential: true,
          userEvent: "input.complete",
          scrollIntoView: true,
        },
      ),
    );
  }
}
export function signatureParams(
  position: Position,
  triggerCharacter?: string,
  isRetrigger = false,
) {
  return {
    position,
    context: {
      triggerKind: triggerCharacter ? 2 : 1,
      ...(triggerCharacter ? { triggerCharacter } : {}),
      isRetrigger,
    },
  };
}
